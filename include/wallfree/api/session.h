/* SPDX-License-Identifier: Apache-2.0 */
/*
 * Sitzungen der Weboberflaeche (Spezifikation 12.1a, F46, SOLL-API-42/43/45):
 * nach einer gelungenen Digest-Anmeldung ueber POST /login gilt der Cookie
 * wf_session wie eine Digest-Anmeldung. Wenige Sitzungen im RAM; eine neue
 * verdraengt die am laengsten unbenutzte. Ende nach WF_SESS_IDLE_MS ohne
 * Anfrage, beim Abmelden, beim Neustart (RAM) und bei geaenderten
 * Zugangsdaten (wf_sess_clear). Keine Bindung an die Absenderadresse.
 */
#ifndef WALLFREE_API_SESSION_H_
#define WALLFREE_API_SESSION_H_

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define WF_SESS_SLOTS   4
#define WF_SESS_TOKEN   16                 /* Byte, 32 Hex-Zeichen im Cookie */
#define WF_SESS_IDLE_MS (24LL * 3600 * 1000)
#define WF_SESS_COOKIE  "wf_session"

struct wf_sess_slot {
	uint8_t tok[WF_SESS_TOKEN];
	int64_t last_ms;
	bool used;
};

struct wf_sess {
	struct wf_sess_slot s[WF_SESS_SLOTS];
};

void wf_sess_init(struct wf_sess *t);

/**
 * Neue Sitzung mit dem Zufallswert @p tok anlegen.
 * @param hex Cookie-Wert (32 Hex-Zeichen + NUL)
 */
void wf_sess_create(struct wf_sess *t, const uint8_t tok[WF_SESS_TOKEN], int64_t now,
		    char hex[2 * WF_SESS_TOKEN + 1]);

/**
 * Cookie-Kopfzeile pruefen; eine gueltige Sitzung gilt danach als benutzt.
 * @param cookie Wert der Kopfzeile Cookie oder NULL
 * @return Platz (>= 0) oder -1
 */
int wf_sess_check(struct wf_sess *t, const char *cookie, int64_t now);

/** Sitzung zur Cookie-Kopfzeile beenden (Abmelden). */
void wf_sess_drop(struct wf_sess *t, const char *cookie, int64_t now);

/** Alle Sitzungen beenden (Zugangsdaten geaendert). */
void wf_sess_clear(struct wf_sess *t);

#ifdef __cplusplus
}
#endif

#endif /* WALLFREE_API_SESSION_H_ */
