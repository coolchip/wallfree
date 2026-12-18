/* SPDX-License-Identifier: Apache-2.0 */
/* Sitzungen der Weboberflaeche, siehe include/wallfree/api/session.h */
#include <string.h>
#include <wallfree/api/session.h>

void wf_sess_init(struct wf_sess *t)
{
	memset(t, 0, sizeof(*t));
}

static void to_hex(const uint8_t *in, char *out)
{
	static const char d[] = "0123456789abcdef";

	for (int i = 0; i < WF_SESS_TOKEN; i++) {
		out[2 * i] = d[in[i] >> 4];
		out[2 * i + 1] = d[in[i] & 15];
	}
	out[2 * WF_SESS_TOKEN] = '\0';
}

static int hexval(char c)
{
	if (c >= '0' && c <= '9') {
		return c - '0';
	}
	if (c >= 'a' && c <= 'f') {
		return c - 'a' + 10;
	}
	return -1;
}

void wf_sess_create(struct wf_sess *t, const uint8_t tok[WF_SESS_TOKEN], int64_t now,
		    char hex[2 * WF_SESS_TOKEN + 1])
{
	int pick = 0;

	for (int i = 0; i < WF_SESS_SLOTS; i++) {
		struct wf_sess_slot *s = &t->s[i];

		if (!s->used || now - s->last_ms >= WF_SESS_IDLE_MS) {
			pick = i;
			break;
		}
		if (s->last_ms < t->s[pick].last_ms) {
			pick = i;
		}
	}
	memcpy(t->s[pick].tok, tok, WF_SESS_TOKEN);
	t->s[pick].last_ms = now;
	t->s[pick].used = true;
	to_hex(tok, hex);
}

/* Wert von wf_session aus der Cookie-Kopfzeile ("a=b; wf_session=..; c=d") als Bytes */
static bool cookie_token(const char *c, uint8_t tok[WF_SESS_TOKEN])
{
	const size_t nlen = sizeof(WF_SESS_COOKIE) - 1;

	while (c != NULL && *c != '\0') {
		while (*c == ' ' || *c == ';') {
			c++;
		}
		if (strncmp(c, WF_SESS_COOKIE, nlen) == 0 && c[nlen] == '=') {
			const char *v = c + nlen + 1;
			int i;

			for (i = 0; i < 2 * WF_SESS_TOKEN; i++) {
				if (hexval(v[i]) < 0) {
					break;
				}
			}
			if (i == 2 * WF_SESS_TOKEN && (v[i] == '\0' || v[i] == ';' || v[i] == ' ')) {
				for (i = 0; i < WF_SESS_TOKEN; i++) {
					tok[i] = (uint8_t)(hexval(v[2 * i]) << 4 | hexval(v[2 * i + 1]));
				}
				return true;
			}
		}
		c = strchr(c, ';');
	}
	return false;
}

/* Vergleich ohne fruehen Abbruch: die Laufzeit verraet nicht, wie viele Byte stimmen */
static bool same(const uint8_t *a, const uint8_t *b)
{
	uint8_t d = 0;

	for (int i = 0; i < WF_SESS_TOKEN; i++) {
		d |= a[i] ^ b[i];
	}
	return d == 0;
}

static int find(struct wf_sess *t, const char *cookie, int64_t now)
{
	uint8_t tok[WF_SESS_TOKEN];
	int hit = -1;

	if (!cookie_token(cookie, tok)) {
		return -1;
	}
	for (int i = 0; i < WF_SESS_SLOTS; i++) {
		struct wf_sess_slot *s = &t->s[i];

		if (!s->used) {
			continue;
		}
		if (now - s->last_ms >= WF_SESS_IDLE_MS) {
			s->used = false;
			continue;
		}
		if (same(s->tok, tok)) {
			hit = i;
		}
	}
	return hit;
}

int wf_sess_check(struct wf_sess *t, const char *cookie, int64_t now)
{
	int i = find(t, cookie, now);

	if (i >= 0) {
		t->s[i].last_ms = now;
	}
	return i;
}

void wf_sess_drop(struct wf_sess *t, const char *cookie, int64_t now)
{
	int i = find(t, cookie, now);

	if (i >= 0) {
		t->s[i].used = false;
	}
}

void wf_sess_clear(struct wf_sess *t)
{
	wf_sess_init(t);
}
