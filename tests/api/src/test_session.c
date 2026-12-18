/* SPDX-License-Identifier: Apache-2.0 */
/* Tests Sitzungen der Weboberflaeche (F46, SOLL-API-42/43/45) */
#include <string.h>
#include <zephyr/ztest.h>
#include <wallfree/api/session.h>

static struct wf_sess t;

static void before(void *f)
{
	ARG_UNUSED(f);
	wf_sess_init(&t);
}

ZTEST_SUITE(api_session, NULL, NULL, before, NULL, NULL);

static void tok(uint8_t v, uint8_t out[WF_SESS_TOKEN])
{
	for (int i = 0; i < WF_SESS_TOKEN; i++) {
		out[i] = (uint8_t)(v + i * 17);
	}
}

static void cookie_for(uint8_t v, int64_t now, char *ck, size_t size)
{
	uint8_t b[WF_SESS_TOKEN];
	char hex[2 * WF_SESS_TOKEN + 1];

	tok(v, b);
	wf_sess_create(&t, b, now, hex);
	snprintf(ck, size, WF_SESS_COOKIE "=%s", hex);
}

ZTEST(api_session, test_create_check)
{
	char ck[80];
	char other[120];

	cookie_for(1, 1000, ck, sizeof(ck));
	zassert_equal(strlen(ck), sizeof(WF_SESS_COOKIE) + 2 * WF_SESS_TOKEN);
	zassert_true(wf_sess_check(&t, ck, 2000) >= 0);
	/* zwischen anderen Cookies */
	snprintf(other, sizeof(other), "a=1; %s; b=2", ck);
	zassert_true(wf_sess_check(&t, other, 2000) >= 0);
	zassert_equal(wf_sess_check(&t, NULL, 2000), -1);
	zassert_equal(wf_sess_check(&t, "", 2000), -1);
	zassert_equal(wf_sess_check(&t, "x" WF_SESS_COOKIE "=00", 2000), -1);
	/* ein Zeichen anders, zu kurz, zu lang, Grossbuchstaben */
	char bad[96];

	strcpy(bad, ck);
	bad[strlen(bad) - 1] ^= 1;
	zassert_equal(wf_sess_check(&t, bad, 2000), -1);
	strcpy(bad, ck);
	bad[strlen(bad) - 1] = '\0';
	zassert_equal(wf_sess_check(&t, bad, 2000), -1);
	snprintf(bad, sizeof(bad), "%s0", ck);
	zassert_equal(wf_sess_check(&t, bad, 2000), -1);
}

ZTEST(api_session, test_idle_expiry_and_refresh)
{
	char ck[80];

	cookie_for(1, 0, ck, sizeof(ck));
	/* jede Anfrage verlaengert */
	zassert_true(wf_sess_check(&t, ck, WF_SESS_IDLE_MS - 1) >= 0);
	zassert_true(wf_sess_check(&t, ck, 2 * WF_SESS_IDLE_MS - 2) >= 0);
	/* 24 h ohne Anfrage: abgelaufen, auch spaeter nicht wieder gueltig */
	zassert_equal(wf_sess_check(&t, ck, 3 * WF_SESS_IDLE_MS - 2), -1);
	zassert_equal(wf_sess_check(&t, ck, 3 * WF_SESS_IDLE_MS - 1), -1);
}

ZTEST(api_session, test_evict_least_recently_used)
{
	char ck[WF_SESS_SLOTS + 1][80];

	for (int i = 0; i < WF_SESS_SLOTS; i++) {
		cookie_for((uint8_t)i, 100 + i, ck[i], sizeof(ck[i]));
	}
	/* die erste wird benutzt, also verdraengt die neue die zweite */
	zassert_true(wf_sess_check(&t, ck[0], 1000) >= 0);
	cookie_for(200, 1001, ck[WF_SESS_SLOTS], sizeof(ck[0]));
	zassert_true(wf_sess_check(&t, ck[0], 1002) >= 0);
	zassert_equal(wf_sess_check(&t, ck[1], 1002), -1);
	for (int i = 2; i <= WF_SESS_SLOTS; i++) {
		zassert_true(wf_sess_check(&t, ck[i], 1002) >= 0, "Sitzung %d", i);
	}
}

ZTEST(api_session, test_drop_and_clear)
{
	char a[80], b[80];

	cookie_for(1, 0, a, sizeof(a));
	cookie_for(2, 0, b, sizeof(b));
	wf_sess_drop(&t, a, 10);
	zassert_equal(wf_sess_check(&t, a, 10), -1);
	zassert_true(wf_sess_check(&t, b, 10) >= 0);
	wf_sess_clear(&t);
	zassert_equal(wf_sess_check(&t, b, 10), -1);
}
