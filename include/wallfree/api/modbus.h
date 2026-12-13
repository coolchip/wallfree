/* SPDX-License-Identifier: Apache-2.0 */
/*
 * Modbus-TCP-Server "wie wallbe/Compleo" (Soll-Spezifikation 12.8, SOLL-MB-*, F41).
 * Registerbelegung wie die Originalfirmware der wallbe Eco 2.0: Adresse = Feldnummer
 * (Analyse wallbe2 docs/modbus-slave.md). Reines C ohne Netzwerk, auf dem PC testbar.
 *
 * Der Aufrufer haelt beim Aufruf von wf_mb_handle() und wf_mb_tick() die Sperre der
 * Ladelogik.
 */
#ifndef WALLFREE_API_MODBUS_H_
#define WALLFREE_API_MODBUS_H_

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <wallfree/api/sysconf.h>
#include <wallfree/evse/charger.h>
#include <wallfree/evse/param.h>
#include <wallfree/meter/meter.h>

#ifdef __cplusplus
extern "C" {
#endif

#define WF_MB_PORT     502
#define WF_MB_ADU_MAX  260 /**< MBAP (7) + PDU (253) */
#define WF_MB_REGS_MAX 125 /**< Register je Lesezugriff */
#define WF_MB_BITS_MAX 2000

/* Ausnahmecodes */
#define WF_MB_EX_FUNCTION 1
#define WF_MB_EX_ADDRESS  2
#define WF_MB_EX_VALUE    3
#define WF_MB_EX_FAILURE  4

/** Werte ausserhalb der Ladelogik (Netz, Firmware), vom Aufrufer */
struct wf_mb_info {
	const char *version;  /**< Firmwarestand, Register 105/149 */
	const char *hostname; /**< Register 310..314 */
	uint8_t mac[6];
	bool dhcp;
	uint32_t ip, netmask, gateway; /**< a.b.c.d als (a << 24) | ... */
	/* Schreiben von Einstellungen (wie Original, F41); NULL = nicht schreibbar */
	void *ctx;
	/** persistenten Parameter speichern, nachdem er gesetzt ist */
	void (*persist)(void *ctx, const struct evse_param *p, int32_t v);
	/** Netzwerk (310..326, 404) setzen und speichern, wirkt nach Neustart;
	 *  @return 0 oder Ausnahmecode (z. B. wf_mb_net_apply, Pruefung abgelehnt) */
	int (*net_write)(void *ctx, uint16_t a, const uint16_t *v, uint16_t n);
};

/** Zustand des Servers ueber alle Verbindungen (nur RAM) */
struct wf_mb_state {
	bool init;
	bool enabled;        /**< Coil 400 */
	uint16_t setpoint;   /**< Register 528, 0,1 A */
	int32_t last_ma;     /**< zuletzt von hier gesetzter bzw. gesehener Slot external */
	bool plugged;        /**< Fahrzeug angesteckt (CP != A) */
	bool e_start_valid;
	int64_t e_start_wh;  /**< Zaehlerstand beim Anstecken */
	uint32_t requests;   /**< Zaehler fuer die Anzeige */
	uint32_t writes;
	uint32_t exceptions;
};

/**
 * Laenge der vollstaendigen Anfrage (MBAP + PDU) aus den ersten @p n Byte.
 * @return Laenge, 0 = Kopf noch unvollstaendig, -1 = ungueltig (Verbindung trennen)
 */
int wf_mb_adu_len(const uint8_t *buf, size_t n);

/**
 * Laufend (etwa jede Sekunde) aufrufen: merkt sich den Zaehlerstand beim Anstecken fuer die
 * Energie des Ladevorgangs (Register 132, 3376). @p m darf NULL sein (kein Zaehler).
 */
void wf_mb_tick(struct wf_mb_state *s, const struct evse *e, const struct meter_values *m);

/**
 * Eine vollstaendige Anfrage bearbeiten.
 * @param resp Puffer mit WF_MB_ADU_MAX Byte
 * @return Laenge der Antwort
 */
size_t wf_mb_handle(struct wf_mb_state *s, struct evse *e, evse_ms_t now,
		    const struct wf_mb_info *info, const struct meter_values *m,
		    const uint8_t *req, size_t n, uint8_t *resp);

/** Inhalt eines Registers (fc 3/4) */
uint16_t wf_mb_read_reg(struct wf_mb_state *s, const struct evse *e, evse_ms_t now,
			const struct wf_mb_info *info, const struct meter_values *m, uint16_t a);

/** Inhalt eines Bits (fc 1/2) */
bool wf_mb_read_bit(struct wf_mb_state *s, const struct evse *e, const struct wf_mb_info *info,
		    uint16_t a);

/**
 * Register 310..326 (Hostname 10 Zeichen, IP, Netzmaske, Gateway je Oktett) bzw. Coil 404
 * (DHCP, v != 0) ab @p a in @p c eintragen, ohne Pruefung der Gesamtkonfiguration.
 * Ein Hostname mit mehr als 10 Zeichen wird dabei auf 10 gekuerzt.
 * @return 0 oder WF_MB_EX_ADDRESS / WF_MB_EX_VALUE
 */
int wf_mb_net_apply(struct wf_sysconf *c, uint16_t a, const uint16_t *v, uint16_t n);

/** Fehlerbits wie Register 107 bzw. 155 des Originals */
uint16_t wf_mb_err107(const struct evse *e);
uint16_t wf_mb_err155(const struct evse *e);

#ifdef __cplusplus
}
#endif

#endif /* WALLFREE_API_MODBUS_H_ */
