/* SPDX-License-Identifier: Apache-2.0 */
/* Tests Modbus TCP "wie wallbe/Compleo" (Soll-Spezifikation 12.8, SOLL-MB-01..30, F41) */
#include <string.h>
#include <zephyr/ztest.h>
#include <wallfree/api/modbus.h>
#include <wallfree/evse/param.h>

static struct evse ev;
static struct wf_mb_state st;
static struct wf_mb_info info;
static struct meter_values mv;
static const struct meter_values *mp;
static int persisted;
static struct wf_sysconf net;

static void fake_persist(void *ctx, const struct evse_param *p, int32_t v)
{
	ARG_UNUSED(ctx);
	ARG_UNUSED(p);
	ARG_UNUSED(v);
	persisted++;
}

static int fake_net(void *ctx, uint16_t a, const uint16_t *v, uint16_t n)
{
	ARG_UNUSED(ctx);
	return wf_mb_net_apply(&net, a, v, n);
}
static uint8_t resp[WF_MB_ADU_MAX];
static size_t rn;

static void before(void *f)
{
	struct evse_config cfg;

	ARG_UNUSED(f);
	evse_config_defaults(&cfg);
	evse_init(&ev, &cfg, EVSE_LOCK_UNLOCKED, 0);
	ev.cur_in.hardware_ma = 16000; /* Drehschalter 16 A */
	memset(&st, 0, sizeof(st));
	memset(&info, 0, sizeof(info));
	info.version = "1.2.3-dev";
	info.hostname = "wallfree-abcdef";
	info.persist = fake_persist;
	info.net_write = fake_net;
	persisted = 0;
	wf_sysconf_defaults(&net);
	memset(&mv, 0, sizeof(mv));
	mp = NULL;
}

ZTEST_SUITE(api_modbus, NULL, NULL, before, NULL, NULL);

/* Anfrage mit Transaktion 0x1234 an Unit 255 senden; PDU aus @p pdu */
static void req(const uint8_t *pdu, size_t n)
{
	uint8_t a[WF_MB_ADU_MAX] = {0x12, 0x34, 0, 0, 0, (uint8_t)(n + 1), 255};

	memcpy(a + 7, pdu, n);
	zassert_equal(wf_mb_adu_len(a, 7 + n), (int)(7 + n));
	rn = wf_mb_handle(&st, &ev, 1000, &info, mp, a, 7 + n, resp);
	zassert_true(rn >= 9);
	zassert_equal(resp[0], 0x12);
	zassert_equal(resp[1], 0x34);
	zassert_equal(resp[6], 255, "Unit-ID zurueck");
	zassert_equal((resp[4] << 8 | resp[5]), rn - 6, "Laenge im Kopf");
}

static uint16_t rd(uint8_t fc, uint16_t a)
{
	uint8_t p[] = {fc, a >> 8, a & 255, 0, 1};

	req(p, sizeof(p));
	zassert_equal(resp[7], fc, "keine Ausnahme bei %u", a);
	return (uint16_t)(resp[9] << 8 | resp[10]);
}

static bool bit(uint8_t fc, uint16_t a)
{
	uint8_t p[] = {fc, a >> 8, a & 255, 0, 1};

	req(p, sizeof(p));
	zassert_equal(resp[7], fc);
	return resp[9] & 1;
}

static int coil(uint16_t a, bool v)
{
	uint8_t p[] = {5, a >> 8, a & 255, v ? 0xFF : 0, 0};

	req(p, sizeof(p));
	return resp[7] == 5 ? 0 : resp[8];
}

static int wreg(uint16_t a, uint16_t v)
{
	uint8_t p[] = {6, a >> 8, a & 255, v >> 8, v & 255};

	req(p, sizeof(p));
	return resp[7] == 6 ? 0 : resp[8];
}

static uint32_t rd32(uint16_t a)
{
	return rd(4, a) | (uint32_t)rd(4, a + 1) << 16; /* niederwertiges Wort zuerst */
}

ZTEST(api_modbus, test_framing)
{
	uint8_t a[12] = {0, 1, 0, 0, 0, 6, 255, 4, 0, 100, 0, 1};

	zassert_equal(wf_mb_adu_len(a, 5), 0, "Kopf unvollstaendig");
	zassert_equal(wf_mb_adu_len(a, 6), 12);
	a[3] = 1;
	zassert_equal(wf_mb_adu_len(a, 12), -1, "Protokoll != 0");
	a[3] = 0;
	a[5] = 1;
	zassert_equal(wf_mb_adu_len(a, 12), -1, "Laenge < 2");
	a[4] = 1;
	zassert_equal(wf_mb_adu_len(a, 12), -1, "Laenge > 254");
}

/* SOLL-MB-10: Status, Kabel, DIP, Firmware wie im Original */
ZTEST(api_modbus, test_status_registers)
{
	ev.status = EVSE_CP_C;
	ev.out.cp_duty = 266;
	ev.cur.allowed_ma = 16000;
	zassert_equal(rd(4, 100), 'C');
	zassert_equal(rd(3, 100), 'C', "Input und Holding gemeinsam");
	ev.out.cp_duty = EVSE_DUTY_OFF;
	zassert_equal(rd(4, 100), 'B', "F36: C ohne erlaubten Strom als B");
	ev.out.cp_duty = 266;
	ev.cur.allowed_ma = 0;
	zassert_equal(rd(4, 100), 'B');
	ev.pp.cable_a = 20;
	zassert_equal(rd(4, 101), 20);
	ev.pp.cable_a = -1;
	zassert_equal(rd(4, 101), 0xFFFF, "ungueltig = -1");
	ev.cfg.dip = 0x209; /* D1, D4, D10 */
	zassert_equal(rd(4, 104), 0x209);
	zassert_equal(rd(4, 105), '1' | '.' << 8, "Text: erstes Zeichen im Low-Byte");
	zassert_equal(rd(4, 106), '2' | '.' << 8);
	zassert_equal(rd(4, 149), 0x2E31);
	zassert_equal(rd(4, 152), 'd' | 'e' << 8);
	zassert_equal(rd(4, 153), 'v');
	zassert_equal(rd(4, 154), 0);
	zassert_equal(rd(4, 999), 0, "unbekannte Adresse liest 0");
	zassert_equal(rd(3, 327), 15, "Ausgang ER (Werkswert)");
	zassert_equal(rd(3, 390), 1, "Schuetzueberwachung");
	zassert_equal(rd(3, 520), 3, "Eingang LD");
	zassert_equal(rd(3, 801), 16, "Drehschalter in A");
}

/* SOLL-MB-11: Fehlerbits 107/155 */
ZTEST(api_modbus, test_errors)
{
	ev.errors = EVSE_ERR_CABLE_REJECT;
	zassert_equal(wf_mb_err107(&ev), 1u << 0, "D3 aus: 13 und 20 A");
	ev.cfg.dip = 0x7;
	zassert_equal(wf_mb_err107(&ev), 1u << 1, "D3 an: 13 A");
	ev.errors = EVSE_ERR_RCM_DC6 | EVSE_ERR_CONTACTOR;
	zassert_equal(rd(4, 107), (1u << 14) | (1u << 11));
	zassert_equal(rd(4, 155), 1u << 5);
	ev.errors = EVSE_ERR_INPUT | EVSE_ERR_RCM_AC30;
	zassert_equal(wf_mb_err155(&ev), (1u << 1) | (1u << 6));
	ev.errors = 0;
	ev.avail_missing = true;
	zassert_equal(rd(4, 107), 1u << 4, "Status F mangels Verfuegbarkeit");
}

/* SOLL-MB-20/21, F41: Ablauf wie evcc (Vorlagen wallbe und phoenix-ev-eth) */
ZTEST(api_modbus, test_evcc_flow)
{
	zassert_equal(rd(3, 528), 160, "Start: Drehschalter x 10 (>= 60: 0,1-A-Modus)");
	zassert_true(bit(1, 400), "external > 0: frei");
	zassert_equal(ev.rt.external_ma, 80000, "Werkswert unveraendert");

	zassert_ok(coil(400, false));
	zassert_equal(ev.rt.external_ma, 0, "Freigabe weg -> Slot external 0");
	zassert_false(bit(1, 400));
	zassert_ok(wreg(528, 100));
	zassert_equal(ev.rt.external_ma, 0, "ohne Freigabe nur gemerkt");
	zassert_equal(rd(3, 528), 100);
	zassert_ok(coil(400, true));
	zassert_equal(ev.rt.external_ma, 10000);
	zassert_ok(wreg(528, 163));
	zassert_equal(ev.rt.external_ma, 16300, "0,1 A");
	zassert_ok(wreg(528, 1000));
	zassert_equal(ev.rt.external_ma, 80000, "saettigt bei 80 A");
	zassert_equal(rd(3, 528), 800);
	zassert_ok(wreg(528, 5));
	zassert_equal(ev.rt.external_ma, 0, "unter 6 A: Sperre");
	zassert_true(bit(1, 400), "Freigabe bleibt");
	zassert_equal(rd(3, 528), 5);
	zassert_ok(wreg(528, 0));
	zassert_ok(wreg(528, 60));
	zassert_equal(ev.rt.external_ma, 6000, "wieder frei mit 6 A");
}

/* F47: evcc im Ampere-Modus (Erkennung beim Start gescheitert) */
ZTEST(api_modbus, test_whole_amperes)
{
	zassert_ok(wreg(528, 16));
	zassert_equal(ev.rt.external_ma, 16000, "16 = 16 A");
	zassert_equal(rd(3, 528), 160, "in 0,1 A abgelegt: evcc erkennt beim Start 0,1 A");
	zassert_ok(wreg(528, 6));
	zassert_equal(ev.rt.external_ma, 6000, "Untergrenze 6 A");
	zassert_ok(wreg(528, 59));
	zassert_equal(ev.rt.external_ma, 59000);
	zassert_equal(rd(3, 528), 590);
	zassert_ok(wreg(528, 60));
	zassert_equal(ev.rt.external_ma, 6000, "ab 60 wieder 0,1 A");
	zassert_ok(wreg(528, 1));
	zassert_equal(ev.rt.external_ma, 0, "1..5 sperrt");
	zassert_ok(coil(400, false));
	zassert_ok(wreg(528, 32));
	zassert_equal(ev.rt.external_ma, 0, "ohne Freigabe nur gemerkt");
	zassert_equal(rd(3, 528), 320);
	zassert_ok(coil(400, true));
	zassert_equal(ev.rt.external_ma, 32000);
}

/* F41: Modbus und HTTP schreiben denselben Slot, der letzte gewinnt */
ZTEST(api_modbus, test_last_writer_wins)
{
	zassert_ok(wreg(528, 100));
	zassert_equal(ev.rt.external_ma, 10000);
	zassert_ok(evse_param_set_by_name(&ev, "external_current", 12500, 0));
	zassert_equal(rd(3, 528), 125, "HTTP-Wert sichtbar");
	zassert_true(bit(1, 400));
	zassert_ok(evse_param_set_by_name(&ev, "external_current", 0, 0));
	zassert_false(bit(1, 400), "HTTP 0 = keine Freigabe");
	zassert_equal(rd(3, 528), 125, "Sollwert bleibt");
	zassert_ok(coil(400, true));
	zassert_equal(ev.rt.external_ma, 12500, "Modbus gibt mit letztem Sollwert frei");
}

/* SOLL-MB-22: Steuerwerte und Einstellungen schreibbar, nicht Neustart, Werksreset, Schalter */
ZTEST(api_modbus, test_write_rules_and_exceptions)
{
	zassert_equal(wreg(100, 0), WF_MB_EX_ADDRESS, "Status nicht schreibbar");
	zassert_equal(wreg(800, 1), WF_MB_EX_ADDRESS, "kein Werksreset ueber Modbus");
	zassert_equal(wreg(801, 63), WF_MB_EX_ADDRESS, "Drehschalter nicht schreibbar");
	zassert_equal(wreg(802, 0), WF_MB_EX_ADDRESS, "DIP nicht schreibbar");
	zassert_equal(coil(413, true), WF_MB_EX_ADDRESS, "kein Neustart ueber Modbus");
	zassert_equal(coil(417, true), WF_MB_EX_ADDRESS, "kein Update ueber Modbus");
	zassert_equal(persisted, 0);

	uint8_t bad_coil[] = {5, 0x01, 0x91, 0x12, 0x34};

	req(bad_coil, sizeof(bad_coil));
	zassert_equal(resp[7], 0x85);
	zassert_equal(resp[8], WF_MB_EX_VALUE);

	uint8_t fc8[] = {8, 0, 0, 0, 0};

	req(fc8, sizeof(fc8));
	zassert_equal(resp[7], 0x88);
	zassert_equal(resp[8], WF_MB_EX_FUNCTION);

	uint8_t many[] = {3, 0, 100, 0, 126};

	req(many, sizeof(many));
	zassert_equal(resp[8], WF_MB_EX_VALUE, "hoechstens 125 Register");

	zassert_ok(coil(402, false));
	zassert_false(ev.rt.available_register);
	zassert_ok(coil(468, true));
	zassert_true(ev.rt.pause_request);
	zassert_ok(coil(405, true));
	zassert_true(ev.rt.register_output[0]);
	zassert_true(bit(1, 405));
	zassert_equal(coil(465, true), WF_MB_EX_FAILURE, "Verriegeln nur in S1");
	zassert_true(st.exceptions >= 8);
}

/* fc 15/16/23: erst pruefen, dann schreiben */
ZTEST(api_modbus, test_multiple_writes)
{
	/* 408..413: 413 ist nicht schreibbar -> nichts geschrieben */
	uint8_t fc15[] = {15, 0x01, 0x98, 0, 6, 1, 0x3F};

	req(fc15, sizeof(fc15));
	zassert_equal(resp[8], WF_MB_EX_ADDRESS);
	zassert_false(ev.rt.register_output[3], "nichts halb geschrieben");

	uint8_t fc15ok[] = {15, 0x01, 0x95, 0, 4, 1, 0x05}; /* 405..408 = 1,0,1,0 */

	req(fc15ok, sizeof(fc15ok));
	zassert_equal(resp[7], 15);
	zassert_true(ev.rt.register_output[0] && ev.rt.register_output[2]);
	zassert_false(ev.rt.register_output[1] || ev.rt.register_output[3]);

	uint8_t fc16[] = {16, 0x02, 0x10, 0, 1, 2, 0, 120};

	req(fc16, sizeof(fc16));
	zassert_equal(resp[7], 16);
	zassert_equal(ev.rt.external_ma, 12000);

	uint8_t fc16bad[] = {16, 0x02, 0x10, 0, 2, 4, 0, 130, 0, 1};

	req(fc16bad, sizeof(fc16bad));
	zassert_equal(resp[8], WF_MB_EX_ADDRESS, "529 nicht schreibbar");
	zassert_equal(ev.rt.external_ma, 12000);

	/* 23: 528 = 140 schreiben, 528..528 lesen */
	uint8_t fc23[] = {23, 0x02, 0x10, 0, 1, 0x02, 0x10, 0, 1, 2, 0, 140};

	req(fc23, sizeof(fc23));
	zassert_equal(resp[7], 23);
	zassert_equal(resp[8], 2);
	zassert_equal(resp[9] << 8 | resp[10], 140);
	zassert_equal(ev.rt.external_ma, 14000);
}

/* SOLL-MB-12: Ein- und Ausgaenge 200..208 */
ZTEST(api_modbus, test_io_bits)
{
	ev.din.ch[EVSE_DIN_EN].stable = true;
	ev.din.ch[EVSE_DIN_IN].stable = true;
	ev.out.dout[EVSE_DOUT_CR] = true;

	uint8_t p[] = {2, 0, 200, 0, 9};

	req(p, sizeof(p));
	zassert_equal(resp[8], 2, "zwei Byte");
	/* 200 LD, 201 EN, 202 ML, 203 XR, 204 ER, 205 LR, 206 VR, 207 CR, 208 IN */
	zassert_equal(resp[9], (1 << 1) | (1 << 7));
	zassert_equal(resp[10], 1);
	ev.lock.state = EVSE_LOCK_LOCKED;
	zassert_true(bit(1, 465));
	zassert_false(bit(1, 9999), "unbekannt = 0");
}

/* SOLL-MB-13: Zaehlerwerte in V, A, W, kWh, Wh; niederwertiges Wort zuerst */
ZTEST(api_modbus, test_meter_values)
{
	zassert_equal(rd32(108), 0, "ohne Zaehler 0");
	mp = &mv;
	mv.type = METER_SDM630;
	mv.valid[METER_U1] = true;
	mv.v[METER_U1] = 230456;
	mv.valid[METER_I2] = true;
	mv.v[METER_I2] = 15600;
	mv.valid[METER_P] = true;
	mv.v[METER_P] = -1500000;
	mv.valid[METER_F] = true;
	mv.v[METER_F] = 49980;
	mv.valid[METER_E_IMP] = true;
	mv.v[METER_E_IMP] = 71234567; /* Wh */

	zassert_equal(rd32(108), 230);
	zassert_equal(rd32(116), 16, "gerundet");
	zassert_equal((int32_t)rd32(120), -1500);
	zassert_equal(rd32(134), 50);
	zassert_equal(rd32(128), 71235, "kWh");
	zassert_equal(rd32(904), 71234567u, "Wh");
	zassert_equal(rd(3, 2980), 71234567u & 0xFFFF);
	zassert_equal(rd(3, 2981), 71234567u >> 16);
	zassert_equal(rd(3, 2982), 0);
	zassert_equal(rd32(110), 0, "U2 nicht geliefert");

	/* Energie des Ladevorgangs ab dem Anstecken */
	ev.status = EVSE_CP_A;
	wf_mb_tick(&st, &ev, mp);
	ev.status = EVSE_CP_B;
	wf_mb_tick(&st, &ev, mp);
	mv.v[METER_E_IMP] += 2500;
	ev.status = EVSE_CP_C;
	wf_mb_tick(&st, &ev, mp);
	zassert_equal(rd(3, 3376), 2500);
	zassert_equal(rd32(132), 3, "kWh gerundet");
	ev.status = EVSE_CP_A;
	wf_mb_tick(&st, &ev, mp);
	zassert_equal(rd(3, 3376), 0, "abgesteckt");
}

/* Netz: MAC, Name, Adressen nur lesbar */
ZTEST(api_modbus, test_network)
{
	static const uint8_t mac[6] = {0x02, 0x12, 0x34, 0x56, 0x78, 0x9A}; /* erfunden */

	memcpy(info.mac, mac, 6);
	info.ip = 0xC0A80008;
	info.netmask = 0xFFFFFF00;
	info.gateway = 0xC0A80001;
	info.dhcp = true;
	zassert_equal(rd(3, 301), 0x1202, "erstes Byte im Low-Byte");
	zassert_equal(rd(3, 302), 0x5634);
	zassert_equal(rd(3, 303), 0x9A78);
	zassert_equal(rd(3, 315), 192);
	zassert_equal(rd(3, 318), 8);
	zassert_equal(rd(3, 322), 0);
	zassert_equal(rd(3, 326), 1);
	zassert_equal(rd(3, 310), 'w' | 'a' << 8);
	zassert_true(bit(1, 404));
}

/* SOLL-MB-22: Einstellungen wie im Original schreibbar und gespeichert (Nutzer 2026-12-13) */
ZTEST(api_modbus, test_write_settings)
{
	zassert_ok(wreg(327, 18));
	zassert_equal(evse_param_get(&ev, evse_param_find("out_function_er")), 18);
	zassert_equal(rd(3, 327), 18);
	zassert_ok(wreg(390, 0));
	zassert_equal(ev.cfg.contactor_monitor, 0);
	zassert_equal(persisted, 2, "wie HTTP gespeichert");
	zassert_equal(wreg(390, 9), WF_MB_EX_VALUE, "Grenzen wie HTTP");
	zassert_equal(ev.cfg.contactor_monitor, 0);
	zassert_ok(coil(412, true));
	zassert_true(ev.cfg.reject_state_d);
	zassert_equal(persisted, 3);

	/* Netzwerk am Stueck: 310..326 mit fc 16, DHCP ueber Coil 404 */
	uint8_t fc16[] = {16, 0x01, 0x3B, 0, 4, 8, 0, 10, 0, 0, 0, 0, 0, 5}; /* 315..318 */

	req(fc16, sizeof(fc16));
	zassert_equal(resp[7], 16);
	zassert_equal(net.ip, 0x0A000005);
	zassert_ok(wreg(322, 0));
	zassert_equal(net.netmask, 0xFFFFFF00u);
	zassert_equal(wreg(323, 256), WF_MB_EX_VALUE, "Oktett > 255");
	zassert_ok(coil(404, false));
	zassert_false(net.dhcp);
	zassert_ok(wreg(310, 'a' | 'b' << 8));
	zassert_ok(wreg(311, 'c'));
	zassert_str_equal(net.hostname, "abc");
	zassert_equal(persisted, 3, "Netzwerk speichert die Anwendung");

	info.net_write = NULL;
	zassert_equal(coil(404, true), WF_MB_EX_ADDRESS);
}
