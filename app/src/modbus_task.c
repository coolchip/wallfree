/* SPDX-License-Identifier: Apache-2.0 */
/*
 * Modbus-TCP-Server "wie wallbe/Compleo" (Soll-Spezifikation 12.8, SOLL-MB-*), siehe
 * modbus_task.h. Ein Thread niedrigster Prioritaet bedient den Port und bis zu
 * MB_CLIENTS Verbindungen mit zsock_poll; das Protokoll steht in lib/api/modbus.c.
 *
 * Die Sperre der Ladelogik wird nur fuer die Bearbeitung einer Anfrage gehalten, nie
 * waehrend des Sendens. Gesendet wird ohne Warten (die Antworten sind klein); ein
 * Client, der nicht abnimmt, wird getrennt. Ein Ausfall des Clients beruehrt die
 * Ladelogik nicht; Freigabe und Sollstrom bleiben wie zuletzt geschrieben (F41).
 */
#include <errno.h>
#include <string.h>
#include <zephyr/kernel.h>
#include <zephyr/logging/log.h>
#include <zephyr/net/hostname.h>
#include <zephyr/net/net_if.h>
#include <zephyr/net/socket.h>
#include <wallfree/api/modbus.h>
#include "evse_task.h"
#include "meter_task.h"
#include "modbus_task.h"
#include "netcfg.h"
#include "storage.h"
#include "sysinfo.h"

LOG_MODULE_REGISTER(mbtcp, LOG_LEVEL_INF);

#define MB_STACK      1536
#define MB_PRIO       K_LOWEST_APPLICATION_THREAD_PRIO
#define MB_CLIENTS    2
#define MB_TICK_MS    1000
#define MB_IDLE_MS    120000 /* ruhende Verbindung trennen */
#define MB_RETRY_MS   5000   /* Port nicht belegbar: erneut versuchen */

struct mb_client {
	int fd;
	size_t n;
	int64_t last;
	uint8_t buf[WF_MB_ADU_MAX];
};

static struct mb_client cl[MB_CLIENTS];
static uint8_t resp[WF_MB_ADU_MAX];
static struct wf_mb_state state;
static int lfd = -1;
static uint16_t port = WF_MB_PORT;
static K_MUTEX_DEFINE(st_mtx);
static struct modbus_status st;

static void set_status(void)
{
	uint8_t n = 0;

	for (int i = 0; i < MB_CLIENTS; i++) {
		n += cl[i].fd >= 0;
	}
	k_mutex_lock(&st_mtx, K_FOREVER);
	st.listening = lfd >= 0;
	st.clients = n;
	st.requests = state.requests;
	st.writes = state.writes;
	st.exceptions = state.exceptions;
	k_mutex_unlock(&st_mtx);
}

static void client_close(struct mb_client *c)
{
	if (c->fd >= 0) {
		(void)zsock_close(c->fd);
		c->fd = -1;
		c->n = 0;
		k_mutex_lock(&st_mtx, K_FOREVER);
		st.disconnects++;
		k_mutex_unlock(&st_mtx);
	}
}

static void stop(void)
{
	for (int i = 0; i < MB_CLIENTS; i++) {
		client_close(&cl[i]);
	}
	if (lfd >= 0) {
		(void)zsock_close(lfd);
		lfd = -1;
		LOG_INF("Modbus TCP aus");
	}
}

static int start(void)
{
	struct net_sockaddr_in a = {.sin_family = NET_AF_INET, .sin_port = net_htons(port)};
	int one = 1;
	int fd = zsock_socket(NET_AF_INET, NET_SOCK_STREAM, NET_IPPROTO_TCP);

	if (fd < 0) {
		return -errno;
	}
	(void)zsock_setsockopt(fd, ZSOCK_SOL_SOCKET, ZSOCK_SO_REUSEADDR, &one, sizeof(one));
	if (zsock_bind(fd, (struct net_sockaddr *)&a, sizeof(a)) < 0 ||
	    zsock_listen(fd, MB_CLIENTS) < 0) {
		int err = -errno;

		(void)zsock_close(fd);
		return err;
	}
	lfd = fd;
	LOG_INF("Modbus TCP auf Port %u", port);
	return 0;
}

/* Einstellungen schreiben wie HTTP (Lock-Reihenfolge Ladelogik -> Speicher) */
static void persist(void *ctx, const struct evse_param *p, int32_t v)
{
	ARG_UNUSED(ctx);
	(void)storage_save_param(p, v);
}

static int net_write(void *ctx, uint16_t a, const uint16_t *v, uint16_t n)
{
	ARG_UNUSED(ctx);
	return netcfg_modbus_write(a, v, n);
}

/* Werte ausserhalb der Ladelogik */
static void get_info(struct wf_mb_info *info, const struct wf_sysconf *c)
{
	struct net_if *iface = net_if_get_default();
	struct net_linkaddr *ll = iface != NULL ? net_if_get_link_addr(iface) : NULL;
	uint32_t ip, mask;

	memset(info, 0, sizeof(*info));
	info->version = sysinfo_version();
	info->hostname = net_hostname_get();
	if (ll != NULL && ll->len == 6) {
		memcpy(info->mac, ll->addr, 6);
	}
	info->dhcp = c->dhcp;
	netcfg_ipv4(&ip, &mask);
	if (ip != 0) {
		info->ip = net_ntohl(ip);
		info->netmask = net_ntohl(mask);
	} else if (!c->dhcp) {
		info->ip = c->ip;
		info->netmask = c->netmask;
	}
	info->gateway = c->dhcp ? 0 : c->gateway;
	info->persist = persist;
	info->net_write = net_write;
}

static const struct meter_values *get_meter(struct meter_values *mv)
{
	if (meter_task_type() == 0) {
		return NULL;
	}
	(void)meter_task_get(mv);
	return mv;
}

/* vollstaendige Anfragen im Puffer bearbeiten; @return false = trennen */
static bool serve(struct mb_client *c, const struct wf_sysconf *cfg)
{
	for (;;) {
		int len = wf_mb_adu_len(c->buf, c->n);

		if (len < 0) {
			return false;
		}
		if (len == 0 || (size_t)len > c->n) {
			return true;
		}
		struct wf_mb_info info;
		struct meter_values mv;
		const struct meter_values *m = get_meter(&mv);

		get_info(&info, cfg);
		size_t rn = wf_mb_handle(&state, evse_acquire(), k_uptime_get(), &info, m, c->buf,
					 (size_t)len, resp);
		evse_release();

		if (rn > 0 && zsock_send(c->fd, resp, rn, ZSOCK_MSG_DONTWAIT) != (ssize_t)rn) {
			return false;
		}
		memmove(c->buf, c->buf + len, c->n - (size_t)len);
		c->n -= (size_t)len;
	}
}

static void accept_client(void)
{
	int fd = zsock_accept(lfd, NULL, NULL);

	if (fd < 0) {
		return;
	}
	for (int i = 0; i < MB_CLIENTS; i++) {
		if (cl[i].fd < 0) {
			cl[i].fd = fd;
			cl[i].n = 0;
			cl[i].last = k_uptime_get();
			return;
		}
	}
	(void)zsock_close(fd); /* alle Plaetze belegt */
	k_mutex_lock(&st_mtx, K_FOREVER);
	st.rejected++;
	k_mutex_unlock(&st_mtx);
}

static void tick(void)
{
	struct meter_values mv;
	const struct meter_values *m = get_meter(&mv);

	wf_mb_tick(&state, evse_acquire(), m);
	evse_release();
}

static void modbus_entry(void *p1, void *p2, void *p3)
{
	ARG_UNUSED(p1);
	ARG_UNUSED(p2);
	ARG_UNUSED(p3);
	struct wf_sysconf cfg;
	int64_t retry = 0;

	for (int i = 0; i < MB_CLIENTS; i++) {
		cl[i].fd = -1;
	}
	for (;;) {
		netcfg_get(&cfg, NULL);
		tick();
		if (!cfg.modbus_enable) {
			stop();
			set_status();
			k_msleep(MB_TICK_MS);
			continue;
		}
		if (lfd < 0) {
			if (k_uptime_get() < retry) {
				k_msleep(MB_TICK_MS);
				continue;
			}
			int err = start();

			if (err != 0) {
				LOG_WRN("Port %u nicht belegbar (%d)", port, err);
				retry = k_uptime_get() + MB_RETRY_MS;
				continue;
			}
		}

		struct zsock_pollfd fds[1 + MB_CLIENTS];
		int nfds = 0;

		fds[nfds++] = (struct zsock_pollfd){.fd = lfd, .events = ZSOCK_POLLIN};
		for (int i = 0; i < MB_CLIENTS; i++) {
			fds[nfds++] = (struct zsock_pollfd){.fd = cl[i].fd, .events = ZSOCK_POLLIN};
		}
		(void)zsock_poll(fds, nfds, MB_TICK_MS);

		int64_t now = k_uptime_get();

		for (int i = 0; i < MB_CLIENTS; i++) {
			struct mb_client *c = &cl[i];
			short ev = fds[1 + i].revents;

			if (c->fd < 0) {
				continue;
			}
			if (ev & (ZSOCK_POLLERR | ZSOCK_POLLHUP | ZSOCK_POLLNVAL)) {
				client_close(c);
				continue;
			}
			if (ev & ZSOCK_POLLIN) {
				ssize_t r = zsock_recv(c->fd, c->buf + c->n, sizeof(c->buf) - c->n,
						       ZSOCK_MSG_DONTWAIT);

				if (r <= 0 && !(r < 0 && errno == EAGAIN)) {
					client_close(c);
					continue;
				}
				if (r > 0) {
					c->n += (size_t)r;
					c->last = now;
					if (!serve(c, &cfg)) {
						client_close(c);
						continue;
					}
				}
			}
			if (now - c->last > MB_IDLE_MS) {
				client_close(c);
			}
		}
		if (fds[0].revents & ZSOCK_POLLIN) {
			accept_client();
		}
		set_status();
	}
}

K_THREAD_STACK_DEFINE(modbus_stack, MB_STACK);
static struct k_thread modbus_thread;

void modbus_task_start(uint16_t p)
{
	port = p;
	k_thread_create(&modbus_thread, modbus_stack, K_THREAD_STACK_SIZEOF(modbus_stack),
			modbus_entry, NULL, NULL, NULL, MB_PRIO, 0, K_NO_WAIT);
	k_thread_name_set(&modbus_thread, "modbus");
}

void modbus_task_status(struct modbus_status *out)
{
	k_mutex_lock(&st_mtx, K_FOREVER);
	*out = st;
	k_mutex_unlock(&st_mtx);
}
