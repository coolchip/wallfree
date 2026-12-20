/* SPDX-License-Identifier: Apache-2.0 */
/* Modbus-TCP-Server "wie wallbe/Compleo", siehe include/wallfree/api/modbus.h */
#include <string.h>
#include <wallfree/api/modbus.h>
#include <wallfree/evse/param.h>

#define SETPOINT_MAX 800 /* 80 A in 0,1 A */
#define SETPOINT_MIN 60  /* 6 A; 6..59 sind ganze Ampere (F47) */

/* ------------------------------------------------------------ Hilfen */

static uint16_t be16(const uint8_t *p)
{
	return (uint16_t)((p[0] << 8) | p[1]);
}

static void put16(uint8_t *p, uint16_t v)
{
	p[0] = (uint8_t)(v >> 8);
	p[1] = (uint8_t)v;
}

/* Wort k einer Zahl, niederwertiges Wort zuerst (wie das Original) */
static uint16_t word(uint64_t v, unsigned int k)
{
	return (uint16_t)(v >> (16 * k));
}

/* Wort k eines Textes, erstes Zeichen im niederwertigen Byte (wie das Original) */
static uint16_t text_word(const char *t, size_t max, unsigned int k)
{
	size_t n = t != NULL ? strlen(t) : 0, i = 2 * k;
	uint8_t lo = i < n && i < max ? (uint8_t)t[i] : 0;
	uint8_t hi = i + 1 < n && i + 1 < max ? (uint8_t)t[i + 1] : 0;

	return (uint16_t)((hi << 8) | lo);
}

/* Tausendstel auf ganze Einheiten runden */
static int64_t milli_round(int64_t v)
{
	return v >= 0 ? (v + 500) / 1000 : -((-v + 500) / 1000);
}

/* ------------------------------------------------------------ Fehlerbits */

uint16_t wf_mb_err107(const struct evse *e)
{
	evse_err_t f = e->errors;
	uint16_t r = 0;

	if (f & EVSE_ERR_CABLE_REJECT) {
		/* D3 an: nur 13 A abgewiesen (Bit 1), sonst 13 und 20 A (Bit 0) */
		r |= evse_dip(e->cfg.dip, 3) ? 1u << 1 : 1u << 0;
	}
	r |= (f & EVSE_ERR_PP_INVALID) ? 1u << 2 : 0;
	r |= (f & EVSE_ERR_CP_INVALID) ? 1u << 3 : 0;
	r |= e->avail_missing ? 1u << 4 : 0;
	r |= (f & EVSE_ERR_LOCK) ? 1u << 5 : 0;
	r |= (f & EVSE_ERR_UNLOCK) ? 1u << 6 : 0;
	r |= (f & EVSE_ERR_LD_LOST) ? 1u << 7 : 0;
	r |= (f & EVSE_ERR_OVERCURRENT) ? 1u << 8 : 0;
	r |= (f & EVSE_ERR_METER_COMM) ? 1u << 9 : 0;
	r |= (f & EVSE_ERR_STATE_D) ? 1u << 10 : 0;
	r |= (f & EVSE_ERR_CONTACTOR) ? 1u << 11 : 0;
	r |= (f & EVSE_ERR_DIODE) ? 1u << 12 : 0;
	r |= (f & (EVSE_ERR_RCM_DC6 | EVSE_ERR_RCM_AC30 | EVSE_ERR_RCM_TRIP)) ? 1u << 14 : 0;
	return r;
}

uint16_t wf_mb_err155(const struct evse *e)
{
	evse_err_t f = e->errors;

	return (uint16_t)(((f & EVSE_ERR_INPUT) ? 1u << 1 : 0) |
			  ((f & EVSE_ERR_RCM_SELFTEST) ? 1u << 3 : 0) |
			  ((f & EVSE_ERR_RCM_SENSOR) ? 1u << 4 : 0) |
			  ((f & EVSE_ERR_RCM_DC6) ? 1u << 5 : 0) |
			  ((f & EVSE_ERR_RCM_AC30) ? 1u << 6 : 0));
}

/* ------------------------------------------------------------ Sollstrom und Freigabe */

/* Slot external geaendert (HTTP, MQTT, Shell)? Dann gilt der letzte Schreiber (F41). */
static void sync(struct wf_mb_state *s, const struct evse *e)
{
	int32_t ext = e->rt.external_ma;

	if (!s->init) {
		int32_t hw = e->cur_in.hardware_ma > 0 ? e->cur_in.hardware_ma
						       : (int32_t)SETPOINT_MAX * 100;

		s->init = true;
		s->enabled = ext > 0;
		/* wie Original: 528 startet mit dem Drehschalterwert */
		s->setpoint = (uint16_t)(hw / 100 > SETPOINT_MAX ? SETPOINT_MAX : hw / 100);
		s->last_ma = ext;
		return;
	}
	if (ext != s->last_ma) {
		s->enabled = ext > 0;
		if (ext > 0) {
			s->setpoint = (uint16_t)(ext / 100 > SETPOINT_MAX ? SETPOINT_MAX : ext / 100);
		}
		s->last_ma = ext;
	}
}

/* Freigabe und Sollwert auf den Slot external abbilden */
static int apply(struct wf_mb_state *s, struct evse *e, evse_ms_t now)
{
	int32_t ma = s->enabled && s->setpoint >= SETPOINT_MIN ? (int32_t)s->setpoint * 100 : 0;
	int err = evse_param_set_by_name(e, "external_current", ma, now);

	s->last_ma = e->rt.external_ma;
	return err;
}

/* ------------------------------------------------------------ Lesen */

static int64_t energy_wh(const struct meter_values *m)
{
	return m != NULL && m->valid[METER_E_IMP] ? m->v[METER_E_IMP] : 0;
}

static int64_t charged_wh(const struct wf_mb_state *s, const struct meter_values *m)
{
	return s->plugged && s->e_start_valid && m != NULL && m->valid[METER_E_IMP]
		? m->v[METER_E_IMP] - s->e_start_wh : 0;
}

/* 108..141: Zaehlerwerte, je zwei Register */
static int64_t meter_reg(const struct wf_mb_state *s, const struct meter_values *m, unsigned int j)
{
	static const int8_t q[17] = {METER_U1, METER_U2, METER_U3, METER_I1, METER_I2, METER_I3,
				     METER_P,  -1,       -1,       -1,       METER_E_IMP, -1,
				     -2,       METER_F,  -1,       -1,       -1};

	if (m == NULL || j >= sizeof(q) || q[j] == -1) {
		return 0;
	}
	if (q[j] == -2) { /* 132: Energie des Ladevorgangs, kWh */
		return milli_round(charged_wh(s, m));
	}
	/* Tausendstel der WARP-Einheit (mV, mA, mW, mHz, Wh) -> V, A, W, Hz, kWh */
	return m->valid[q[j]] ? milli_round(m->v[q[j]]) : 0;
}

static uint32_t charge_s(const struct evse *e, evse_ms_t now)
{
	evse_ms_t ms = e->charge_ms;

	if (e->state == EVSE_S6_CHARGING && e->charge_start != EVSE_MS_NONE) {
		ms += now - e->charge_start;
	}
	return (uint32_t)(ms / 1000);
}

/* Konfigurationswert mit Feldnummer @p a (327..330, 390, 519..527) */
static bool config_field(const struct evse *e, uint16_t a, int32_t *v)
{
	for (size_t i = 0; i < evse_param_count(); i++) {
		const struct evse_param *p = evse_param_at(i);

		if (p->orig_field == a && p->kind == EVSE_PK_CONFIG) {
			*v = evse_param_get(e, p);
			return true;
		}
	}
	return false;
}

uint16_t wf_mb_read_reg(struct wf_mb_state *s, const struct evse *e, evse_ms_t now,
			const struct wf_mb_info *info, const struct meter_values *m, uint16_t a)
{
	int32_t v;

	sync(s, e);
	switch (a) {
	case 100:
		/* F36 wie WARP: C ohne erlaubten Strom als B (Fahrzeug in C1, Schuetz offen) */
		if (e->status == EVSE_CP_C && evse_allowed_current(e) <= 0) {
			return 'B';
		}
		return (uint16_t)('A' + e->status);
	case 101:
		return (uint16_t)(int16_t)e->pp.cable_a;
	case 102:
	case 103:
		return word(charge_s(e, now), a - 102);
	case 104:
		return (uint16_t)e->cfg.dip;
	case 105:
	case 106:
		return text_word(info->version, 4, a - 105);
	case 107:
		return wf_mb_err107(e);
	case 155:
		return wf_mb_err155(e);
	case 300:
		return (uint16_t)(evse_allowed_current(e) / 100);
	case 528:
		return s->setpoint;
	case 801:
	case 3384:
		return (uint16_t)(e->cur_in.hardware_ma / 1000);
	case 802:
		return (uint16_t)e->cfg.dip;
	default:
		break;
	}
	if (a >= 108 && a <= 141) {
		unsigned int j = (a - 108) / 2;

		return word((uint64_t)meter_reg(s, m, j), (a - 108) % 2);
	}
	if (a >= 149 && a <= 154) {
		return text_word(info->version, 12, a - 149);
	}
	if (a >= 301 && a <= 303) {
		unsigned int k = a - 301;

		return (uint16_t)((info->mac[2 * k + 1] << 8) | info->mac[2 * k]);
	}
	if (a >= 310 && a <= 314) {
		return text_word(info->hostname, 10, a - 310);
	}
	if (a >= 315 && a <= 326) {
		uint32_t ip = a < 319 ? info->ip : a < 323 ? info->netmask : info->gateway;

		return (uint16_t)((ip >> (8 * (3 - (a - 315) % 4))) & 0xff);
	}
	if (a >= 904 && a <= 905) {
		return word((uint64_t)energy_wh(m), a - 904);
	}
	if (a >= 2980 && a <= 2983) {
		return word((uint64_t)energy_wh(m), a - 2980);
	}
	if (a >= 3376 && a <= 3379) {
		return word((uint64_t)charged_wh(s, m), a - 3376);
	}
	if (config_field(e, a, &v)) {
		return (uint16_t)v;
	}
	return 0; /* wie Original: unbekannte Adresse liest 0 */
}

/* Laufzeit- oder Konfigurationswert 0/1 mit Feldnummer @p a */
static const struct evse_param *bit_param(uint16_t a)
{
	for (size_t i = 0; i < evse_param_count(); i++) {
		const struct evse_param *p = evse_param_at(i);

		if (p->orig_field == a && p->kind != EVSE_PK_STATUS && p->min == 0 && p->max == 1) {
			return p;
		}
	}
	return NULL;
}

bool wf_mb_read_bit(struct wf_mb_state *s, const struct evse *e, const struct wf_mb_info *info,
		    uint16_t a)
{
	sync(s, e);
	if (a >= 200 && a <= 203) {
		return e->din.ch[EVSE_DIN_LD + (a - 200)].stable;
	}
	if (a == 208) {
		return e->din.ch[EVSE_DIN_IN].stable;
	}
	if (a >= 204 && a <= 207) {
		return e->out.dout[EVSE_DOUT_ER + (a - 204)];
	}
	switch (a) {
	case 400:
		return s->enabled;
	case 404:
		return info->dhcp;
	case 436:
		return e->release;
	case 465:
		return e->lock.state == EVSE_LOCK_LOCKED;
	case 467:
		return e->cur.blocked;
	default:
		break;
	}
	const struct evse_param *p = bit_param(a);

	return p != NULL && evse_param_get(e, p) != 0;
}

/* ------------------------------------------------------------ Schreiben */

/* Konfiguration mit Feldnummer @p a als Register (keine 0/1-Werte, die sind Coils) */
static const struct evse_param *reg_param(uint16_t a)
{
	for (size_t i = 0; i < evse_param_count(); i++) {
		const struct evse_param *p = evse_param_at(i);

		if (p->orig_field == a && p->kind == EVSE_PK_CONFIG && !(p->min == 0 && p->max == 1)) {
			return p;
		}
	}
	return NULL;
}

static bool net_reg(uint16_t a)
{
	return a >= 310 && a <= 326;
}

/* wie Original: Sollstrom, Konfiguration und Netzwerk (F41, Nutzer 2026-12-13) */
static bool reg_writable(uint16_t a)
{
	return a == 528 || net_reg(a) || reg_param(a) != NULL;
}

/* Steuerwerte, DHCP und Konfiguration 0/1; nicht Neustart, Update, Werksreset (SOLL-MB-22) */
static bool bit_writable(uint16_t a)
{
	const struct evse_param *p = bit_param(a);

	if (a == 404 || (p != NULL && p->kind == EVSE_PK_CONFIG)) {
		return true;
	}
	switch (a) {
	case 400: /* Freigabe */
	case 401: /* 5 % */
	case 402: /* Verfuegbarkeit */
	case 403: /* Verriegelungswunsch */
	case 405:
	case 406:
	case 407:
	case 408: /* Register-Ausgaenge */
	case 440: /* Entriegeln */
	case 465: /* Ver-/Entriegelungszyklus */
	case 468: /* Pause */
		return true;
	default:
		return false;
	}
}

static int param_ex(int err)
{
	return err == EVSE_PARAM_OK ? 0 : err == EVSE_PARAM_E_RANGE ? WF_MB_EX_VALUE : WF_MB_EX_FAILURE;
}

static int net_write(const struct wf_mb_info *info, uint16_t a, const uint16_t *v, uint16_t n)
{
	return info->net_write != NULL ? info->net_write(info->ctx, a, v, n) : WF_MB_EX_ADDRESS;
}

/* gesetzten Wert speichern wie HTTP (persistente Konfiguration) */
static int set_param(struct evse *e, evse_ms_t now, const struct wf_mb_info *info,
		     const struct evse_param *p, int32_t v)
{
	int err = evse_param_set(e, p, v, now);

	if (err == EVSE_PARAM_OK && evse_param_persistent(p) && info->persist != NULL) {
		info->persist(info->ctx, p, v);
	}
	return param_ex(err);
}

static int write_bit(struct wf_mb_state *s, struct evse *e, evse_ms_t now,
		     const struct wf_mb_info *info, uint16_t a, bool v)
{
	if (a == 404) {
		uint16_t w = v;

		return net_write(info, a, &w, 1);
	}
	if (a == 400) {
		s->enabled = v;
		return param_ex(apply(s, e, now));
	}
	if (a == 465) {
		return param_ex(evse_param_set_by_name(e, "lock_state", v ? 1 : 0, now));
	}
	const struct evse_param *p = bit_param(a);

	return p != NULL ? set_param(e, now, info, p, v ? 1 : 0) : WF_MB_EX_ADDRESS;
}

/* einzelnes Register ausser Netzwerk (das schreibt der Aufrufer am Stueck) */
static int write_reg(struct wf_mb_state *s, struct evse *e, evse_ms_t now,
		     const struct wf_mb_info *info, uint16_t a, uint16_t v)
{
	if (a != 528) {
		const struct evse_param *p = reg_param(a);

		return p != NULL ? set_param(e, now, info, p, v) : WF_MB_EX_ADDRESS;
	}
	/*
	 * Ueber dem Hoechstwert saettigen, 1..5 Sperre (unter 6 A). F47: 6..59 sind
	 * ganze Ampere (evcc-Vorlage wallbe, wenn es die 0,1-A-Aufloesung beim Start
	 * nicht erkannt hat) und werden in 0,1 A abgelegt, damit evcc sie beim
	 * naechsten Start wieder erkennt.
	 */
	if (v >= 6 && v < SETPOINT_MIN) {
		v *= 10;
	}
	s->setpoint = v > SETPOINT_MAX ? SETPOINT_MAX : v;
	return param_ex(apply(s, e, now));
}

int wf_mb_net_apply(struct wf_sysconf *c, uint16_t a, const uint16_t *v, uint16_t n)
{
	char host[11];

	memset(host, 0, sizeof(host));
	strncpy(host, c->hostname, 10);
	for (uint16_t i = 0; i < n; i++) {
		uint16_t ai = (uint16_t)(a + i);

		if (ai == 404) {
			c->dhcp = v[i] != 0;
			continue;
		}
		if (ai >= 310 && ai <= 314) {
			host[2 * (ai - 310)] = (char)(v[i] & 0xFF); /* erstes Zeichen im Low-Byte */
			host[2 * (ai - 310) + 1] = (char)(v[i] >> 8);
			continue;
		}
		if (ai < 315 || ai > 326) {
			return WF_MB_EX_ADDRESS;
		}
		if (v[i] > 255) {
			return WF_MB_EX_VALUE;
		}
		uint32_t *f = ai < 319 ? &c->ip : ai < 323 ? &c->netmask : &c->gateway;
		unsigned int sh = 8u * (3u - (unsigned int)((ai - 315) % 4));

		*f = (*f & ~(0xFFu << sh)) | ((uint32_t)v[i] << sh);
	}
	if (a <= 314 && (uint32_t)a + n > 310) {
		strcpy(c->hostname, host); /* bis zum ersten NUL */
	}
	return 0;
}

/* ------------------------------------------------------------ Rahmen */

int wf_mb_adu_len(const uint8_t *buf, size_t n)
{
	if (n < 6) {
		return 0;
	}
	uint16_t proto = be16(buf + 2), len = be16(buf + 4);

	if (proto != 0 || len < 2 || len > WF_MB_ADU_MAX - 6) {
		return -1;
	}
	return 6 + len;
}

void wf_mb_tick(struct wf_mb_state *s, const struct evse *e, const struct meter_values *m)
{
	bool plugged = e->status != EVSE_CP_A;

	if (plugged && !s->plugged) {
		s->e_start_valid = m != NULL && m->valid[METER_E_IMP];
		s->e_start_wh = s->e_start_valid ? m->v[METER_E_IMP] : 0;
	} else if (plugged && !s->e_start_valid && m != NULL && m->valid[METER_E_IMP]) {
		/* Zaehler erst nach dem Anstecken erreichbar: ab jetzt zaehlen */
		s->e_start_valid = true;
		s->e_start_wh = m->v[METER_E_IMP];
	}
	s->plugged = plugged;
}

static size_t exception(struct wf_mb_state *s, uint8_t *resp, uint8_t fc, int ex)
{
	s->exceptions++;
	resp[7] = fc | 0x80;
	resp[8] = (uint8_t)ex;
	return 9;
}

static size_t read_regs(struct wf_mb_state *s, struct evse *e, evse_ms_t now,
			const struct wf_mb_info *info, const struct meter_values *m, uint16_t a,
			uint16_t q, uint8_t *out)
{
	out[0] = (uint8_t)(2 * q);
	for (uint16_t i = 0; i < q; i++) {
		put16(out + 1 + 2 * i, wf_mb_read_reg(s, e, now, info, m, (uint16_t)(a + i)));
	}
	return 1 + 2 * (size_t)q;
}

size_t wf_mb_handle(struct wf_mb_state *s, struct evse *e, evse_ms_t now,
		    const struct wf_mb_info *info, const struct meter_values *m,
		    const uint8_t *req, size_t n, uint8_t *resp)
{
	if (n < 8 || n > WF_MB_ADU_MAX) {
		return 0;
	}
	const uint8_t *pdu = req + 7;
	size_t pn = n - 7;
	uint8_t fc = pdu[0];
	uint8_t *out = resp + 8; /* hinter Funktionscode */
	size_t len = 0;
	int ex = 0;

	s->requests++;
	sync(s, e);
	memcpy(resp, req, 7); /* Transaktion, Protokoll, Unit-ID; Laenge unten */

	switch (fc) {
	case 1:
	case 2: {
		if (pn != 5) {
			ex = WF_MB_EX_VALUE;
			break;
		}
		uint16_t a = be16(pdu + 1), q = be16(pdu + 3);

		if (q == 0 || q > WF_MB_BITS_MAX) {
			ex = WF_MB_EX_VALUE;
			break;
		}
		if ((uint32_t)a + q > 0x10000) {
			ex = WF_MB_EX_ADDRESS;
			break;
		}
		out[0] = (uint8_t)((q + 7) / 8);
		memset(out + 1, 0, out[0]);
		for (uint16_t i = 0; i < q; i++) {
			if (wf_mb_read_bit(s, e, info, (uint16_t)(a + i))) {
				out[1 + i / 8] |= (uint8_t)(1u << (i % 8));
			}
		}
		len = 1 + out[0];
		break;
	}
	case 3:
	case 4: {
		if (pn != 5) {
			ex = WF_MB_EX_VALUE;
			break;
		}
		uint16_t a = be16(pdu + 1), q = be16(pdu + 3);

		if (q == 0 || q > WF_MB_REGS_MAX) {
			ex = WF_MB_EX_VALUE;
			break;
		}
		if ((uint32_t)a + q > 0x10000) {
			ex = WF_MB_EX_ADDRESS;
			break;
		}
		len = read_regs(s, e, now, info, m, a, q, out);
		break;
	}
	case 5: {
		if (pn != 5) {
			ex = WF_MB_EX_VALUE;
			break;
		}
		uint16_t a = be16(pdu + 1), v = be16(pdu + 3);

		if (v != 0xFF00 && v != 0x0000) {
			ex = WF_MB_EX_VALUE;
			break;
		}
		if (!bit_writable(a)) {
			ex = WF_MB_EX_ADDRESS;
			break;
		}
		s->writes++;
		ex = write_bit(s, e, now, info, a, v == 0xFF00);
		memcpy(out, pdu + 1, 4); /* Echo */
		len = 4;
		break;
	}
	case 6: {
		if (pn != 5) {
			ex = WF_MB_EX_VALUE;
			break;
		}
		uint16_t a = be16(pdu + 1), v = be16(pdu + 3);

		if (!reg_writable(a)) {
			ex = WF_MB_EX_ADDRESS;
			break;
		}
		s->writes++;
		ex = net_reg(a) ? net_write(info, a, &v, 1) : write_reg(s, e, now, info, a, v);
		memcpy(out, pdu + 1, 4);
		len = 4;
		break;
	}
	case 15: {
		if (pn < 6) {
			ex = WF_MB_EX_VALUE;
			break;
		}
		uint16_t a = be16(pdu + 1), q = be16(pdu + 3);

		if (q == 0 || q > 1968 || pdu[5] != (q + 7) / 8 || pn != 6u + pdu[5]) {
			ex = WF_MB_EX_VALUE;
			break;
		}
		/* erst alle Adressen pruefen, dann schreiben (nichts halb) */
		for (uint16_t i = 0; i < q && ex == 0; i++) {
			ex = bit_writable((uint16_t)(a + i)) ? 0 : WF_MB_EX_ADDRESS;
		}
		s->writes += ex == 0;
		for (uint16_t i = 0; i < q && ex == 0; i++) {
			ex = write_bit(s, e, now, info, (uint16_t)(a + i),
				       (pdu[6 + i / 8] >> (i % 8)) & 1);
		}
		memcpy(out, pdu + 1, 4);
		len = 4;
		break;
	}
	case 16:
	case 23: {
		/* 23: zuerst schreiben, dann lesen (Modbus-Spezifikation 6.17) */
		size_t w = fc == 16 ? 1 : 5;

		if (pn < w + 5) {
			ex = WF_MB_EX_VALUE;
			break;
		}
		uint16_t a = be16(pdu + w), q = be16(pdu + w + 2);

		if (q == 0 || q > 123 || pdu[w + 4] != 2 * q || pn != w + 5 + 2 * (size_t)q) {
			ex = WF_MB_EX_VALUE;
			break;
		}
		uint16_t ra = be16(pdu + 1), rq = be16(pdu + 3);

		if (fc == 23 && (rq == 0 || rq > WF_MB_REGS_MAX || (uint32_t)ra + rq > 0x10000)) {
			ex = WF_MB_EX_VALUE;
			break;
		}
		for (uint16_t i = 0; i < q && ex == 0; i++) {
			ex = reg_writable((uint16_t)(a + i)) ? 0 : WF_MB_EX_ADDRESS;
		}
		s->writes += ex == 0;
		/* Netzwerk zuerst und am Stueck: IP und Maske werden zusammen geprueft */
		uint16_t n0 = a < 310 ? 310 : a;
		uint16_t n1 = (uint32_t)a + q - 1 > 326 ? 326 : (uint16_t)(a + q - 1);

		if (ex == 0 && n0 <= n1) {
			uint16_t v[17];

			for (uint16_t k = n0; k <= n1; k++) {
				v[k - n0] = be16(pdu + w + 5 + 2 * (k - a));
			}
			ex = net_write(info, n0, v, (uint16_t)(n1 - n0 + 1));
		}
		for (uint16_t i = 0; i < q && ex == 0; i++) {
			uint16_t ai = (uint16_t)(a + i);

			if (!net_reg(ai)) {
				ex = write_reg(s, e, now, info, ai, be16(pdu + w + 5 + 2 * i));
			}
		}
		if (ex != 0) {
			break;
		}
		if (fc == 16) {
			memcpy(out, pdu + 1, 4);
			len = 4;
			break;
		}
		len = read_regs(s, e, now, info, m, ra, rq, out);
		break;
	}
	default:
		ex = WF_MB_EX_FUNCTION;
		break;
	}

	if (ex != 0) {
		len = exception(s, resp, fc, ex);
	} else {
		resp[7] = fc;
		len += 8;
	}
	put16(resp + 4, (uint16_t)(len - 6));
	return len;
}
