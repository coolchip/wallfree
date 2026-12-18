// SPDX-License-Identifier: Apache-2.0
// Weboberflaeche Wallfree (SOLL-API-31): nutzt nur die HTTP-/WebSocket-API.
import { html, render, useState, useEffect, useRef } from './vendor.js';

// ------------------------------------------------------------ API

// Firmware-Update: Der Bootloader bricht einen Upload bei jeder anderen Anfrage ab (ein
// gemeinsamer Zustand fuer alle Verbindungen, wallbe2 docs/bootloader.md). Waehrend des
// Updates stellt die Seite deshalb keine Anfragen ausser denen des Update-Ablaufs.
let quiet = false;

// Anmeldung (F46): eigenes Formular, danach gilt der Sitzungscookie. Ohne gueltige Sitzung
// (401) oder waehrend der Sperre (429) stellt die Seite alle Abfragen ein und zeigt das
// Formular; fuer Abfragen der Seite schickt die Steuerung keine Anmeldeaufforderung, der
// Dialog des Browsers erscheint also nicht.
let authLost = null;
let onAuthLost = () => {};
function loseAuth(r) {
	if (authLost) return;
	const s = parseInt(r.headers.get('Retry-After') || '0', 10);
	authLost = { status: r.status, until: Date.now() + (r.status === 429 ? s * 1000 : 0) };
	onAuthLost(authLost);
}
const authCheck = (r) => { if (r.status === 401 || r.status === 429) loseAuth(r); };

// Anfragen nacheinander: Die Steuerung hat nur 4 HTTP-Verbindungsplaetze, und jede Verbindung
// haelt ihren nach der letzten Anfrage noch 5 s. Parallele Abfragen der Karten oeffnete der
// Browser auf mehreren Verbindungen; so braucht ein Tab einen Platz (dazu den WebSocket).
let queue = Promise.resolve();
function api(path, opts) {
	const run = queue.then(() => request(path, opts));
	queue = run.catch(() => {});
	return run;
}

// X-Wallfree: schreibende Anfragen mit Sitzungscookie brauchen die Kopfzeile (CSRF, SOLL-API-44)
const H = { 'X-Wallfree': '1' };

async function request(path, opts) {
	if (quiet) throw new Error('Update läuft');
	if (authLost) throw new Error('Anmeldung erforderlich');
	const o = Object.assign({ cache: 'no-store', signal: AbortSignal.timeout(10000) }, opts);
	o.headers = Object.assign({}, H, o.headers);
	const r = await fetch(path, o);
	authCheck(r);
	let j = null;
	try { j = await r.json(); } catch (e) { /* leer */ }
	if (!r.ok) {
		const err = new Error((j && j.error) || r.status + ' ' + r.statusText);
		err.status = r.status;
		err.body = j;
		throw err;
	}
	return j;
}
const post = (path, body) => api(path, {
	method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
});
// Konsole (SOLL-SH-19): Kommandozeile hin, Ausgabe als Text zurueck
const shell = (line) => {
	const run = queue.then(async () => {
		if (quiet) throw new Error('Update läuft');
		if (authLost) throw new Error('Anmeldung erforderlich');
		const r = await fetch('/system/shell', { method: 'POST', body: line, cache: 'no-store',
			headers: H, signal: AbortSignal.timeout(20000) });
		authCheck(r);
		const t = await r.text();
		if (!r.ok) throw new Error(r.status === 413 ? 'Kommandozeile zu lang' : t || r.status + ' ' + r.statusText);
		return t;
	});
	queue = run.catch(() => {});
	return run;
};
// MD5 (RFC 1321) fuer den Digest-Pruefwert der Anmeldung; Eingabe als UTF-8
function md5(str) {
	const b = new TextEncoder().encode(str), n = ((b.length + 8) >> 6) + 1, w = new Uint32Array(n * 16);
	for (let i = 0; i < b.length; i++) w[i >> 2] |= b[i] << ((i % 4) * 8);
	w[b.length >> 2] |= 0x80 << ((b.length % 4) * 8);
	w[n * 16 - 2] = b.length * 8;
	const K = [], S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
	for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0;
	let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
	for (let j = 0; j < n * 16; j += 16) {
		let A = a0, B = b0, C = c0, D = d0;
		for (let i = 0; i < 64; i++) {
			let F, g;
			if (i < 16) { F = (B & C) | (~B & D); g = i; }
			else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
			else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
			else { F = C ^ (B | ~D); g = (7 * i) % 16; }
			const t = D, s = S[(i >> 4) * 4 + (i % 4)], x = (A + F + K[i] + w[j + g]) >>> 0;
			D = C; C = B; B = (B + ((x << s) | (x >>> (32 - s)))) >>> 0; A = t;
		}
		a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
	}
	return [a0, b0, c0, d0].map((v) => [0, 8, 16, 24].map((k) => ((v >>> k) & 255).toString(16).padStart(2, '0')).join('')).join('');
}

// Anmelden (SOLL-API-41): Challenge holen, Digest-Antwort fuer POST /login berechnen; das
// Passwort geht nicht ueber das Netz. Bei Erfolg setzt die Steuerung den Sitzungscookie.
// @return Antwort von POST /login
async function login(user, password) {
	const r1 = await fetch('/login', { cache: 'no-store', signal: AbortSignal.timeout(10000) });
	if (!r1.ok) return r1;
	const ch = (await r1.json()).challenge;
	const nonce = /nonce="([^"]+)"/.exec(ch)[1], realm = /realm="([^"]+)"/.exec(ch)[1];
	const cnonce = Array.from(crypto.getRandomValues(new Uint8Array(8)), (x) => x.toString(16).padStart(2, '0')).join('');
	const nc = '00000001';
	const resp = md5(`${md5(`${user}:${realm}:${password}`)}:${nonce}:${nc}:${cnonce}:auth:${md5('POST:/login')}`);
	const esc = (v) => v.replace(/["\\]/g, '\\$&');
	return fetch('/login', { method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(10000), headers: {
		Authorization: `Digest username="${esc(user)}", realm="${realm}", nonce="${nonce}", uri="/login", ` +
			`algorithm=MD5, qop=auth, nc=${nc}, cnonce="${cnonce}", response="${resp}"` } });
}

async function logout() {
	try { await post('/logout', {}); } catch (e) { /* Sitzung ohnehin weg */ }
	authLost = { status: 0, until: 0, out: true };
	onAuthLost(authLost);
}

// Rueckfrage in der Seite statt confirm() (F46); Promise mit true bei Bestaetigung
let onAsk = () => {};
const ask = (text, ok) => new Promise((res) => onAsk({ text, ok: ok || 'OK', res }));

function Ask({ q, done }) {
	const okRef = useRef(null);
	useEffect(() => {
		okRef.current && okRef.current.focus();
		const key = (ev) => { if (ev.key === 'Escape') done(false); };
		addEventListener('keydown', key);
		return () => removeEventListener('keydown', key);
	}, []);
	return html`<div class="modal" onClick=${(ev) => { if (ev.target === ev.currentTarget) done(false); }}>
		<div class="card" role="alertdialog" aria-modal="true">
			<p>${q.text}</p>
			<div class="row actions"><button onClick=${() => done(false)}>Abbrechen</button>
				<button class="primary" ref=${okRef} onClick=${() => done(true)}>${q.ok}</button></div>
		</div>
	</div>`;
}

// Periodisch laden, nur solange die Seite sichtbar ist, beim Zurueckkehren sofort. Gedrosselte
// Hintergrund-Tabs wachen im Handy-Browser alle zugleich im Minutentakt auf; ihre Abfragen
// belegten dann die wenigen Verbindungsplaetze der Steuerung (implementierung.md).
function useEvery(load, ms, deps = []) {
	useEffect(() => {
		const run = () => { if (!document.hidden) load(); };
		run();
		const t = setInterval(run, ms);
		document.addEventListener('visibilitychange', run);
		return () => { clearInterval(t); document.removeEventListener('visibilitychange', run); };
	}, deps);
}
// Abruf mit Browserzeit zur Mitte der Anfrage (F32: die Steuerung hat keine Uhr; ihre
// Zeiten zaehlen ab Start und werden bei jedem Abruf neu gegen die Browseruhr abgeglichen)
async function timed(path) {
	const t0 = Date.now(), j = await api(path);
	return [j, (t0 + Date.now()) / 2];
}

// ------------------------------------------------------------ Texte

const CHARGER = ['Kein Fahrzeug', 'Wartet auf Freigabe', 'Bereit', 'Lädt', 'Fehler'];
const LOCK = ['Initialisierung', 'Entriegelt', 'Verriegelt …', 'Verriegelt', 'Entriegelt …', 'Fehler'];
const STATES = ['S0 Start', 'S1 Bereit', 'S2 Verriegeln', 'S3 Warten', 'S4 Selbsttest', 'S5 PWM an',
	'S6 Laden', 'S7 Beenden', 'S8 Entriegeln', 'S9 Fehler', 'S10 Nicht verfügbar'];
const ERRBITS = ['Kabel abgewiesen', 'PP ungültig', 'CP ungültig', 'Verriegeln', 'Entriegeln',
	'LD verloren', 'Überstrom', 'Zähler', 'Zustand D', 'Schütz', 'Diode', 'Eingang',
	'RCM-Selbsttest', 'RCM-Sensor', 'RCM 6 mA DC', 'RCM 30 mA AC', 'Drehschalter', 'Konfiguration',
	'Intern', 'Schutzpfad ausgelöst'];
const errText = (m) => ERRBITS.filter((_, i) => m & (1 << i)).join(', ') || 'keine';
const amps = (ma) => (ma / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' A';
const num = (v, d) => v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });

// Zaehler (SOLL-MTR-30..32): WARP-Kennungen der Messwerte
const MV = { 1: ['Spannung L1', 'V', 1], 2: ['Spannung L2', 'V', 1], 3: ['Spannung L3', 'V', 1],
	13: ['Strom L1', 'A', 2], 17: ['Strom L2', 'A', 2], 21: ['Strom L3', 'A', 2],
	39: ['Leistung L1', 'W', 0], 48: ['Leistung L2', 'W', 0], 57: ['Leistung L3', 'W', 0],
	74: ['Leistung gesamt', 'W', 0], 364: ['Frequenz', 'Hz', 2], 209: ['Energie Bezug', 'kWh', 3],
	211: ['Energie Einspeisung', 'kWh', 3] };
const METER_STATUS = { off: 'kein Zähler', connecting: 'verbinde …', ok: 'verbunden', error: 'gestört' };
const METER_TYPES = ['kein Zähler', 'ABB B23', 'Eastron SDM630', 'Eastron SDM72D-M V2',
	'Eastron SDM72D-M (V1, nur Summen)'];
const FRAMING = ['8N1', '8E1', '8O1', '8N2'];
// Namen der Funktionscodes nur fuer die Anzeige; das Geraet speichert die Zahl
// (Soll-Spezifikation 9.1/9.3)
const OUT_CODES = ['nie', 'Status A ohne Fehler', 'Status B ohne Fehler', 'B mit PWM, ohne Fehler',
	'B ohne PWM, ohne Fehler', 'Status C', 'Status D', 'Status E oder Fehler (nicht F)', 'Status F',
	'A oder B ohne Fehler', 'A, oder B mit PWM, ohne Fehler', 'A, oder B ohne PWM, ohne Fehler',
	'A/B ohne Fehler oder C', 'A/B ohne Fehler oder D', 'A/B ohne Fehler, C oder D', 'E, F oder Fehler',
	'C oder D (lädt)', 'PWM an', 'gültiger Kabelwert', 'kein gültiger Kabelwert', 'Kabel 13 A', 'Kabel 20 A',
	'Kabel 32 A', 'Kabel 63 A', 'Kabel 13 oder 20 A', 'Kabel 13, 20 oder 32 A', 'Kabel abgewiesen',
	'Schütz ein', 'Belüftung (Laden mit Status D)', 'Verriegelungsanforderung', 'Schnittstellen-Ausgang 1',
	'Schnittstellen-Ausgang 2', 'Schnittstellen-Ausgang 3', 'Schnittstellen-Ausgang 4', 'Überstromfehler',
	'Schützfehler', 'Fehler Zustand D', 'B ohne Fehler, C oder D', 'A/B bei aktivem Eingangscode 19',
	'Freigabe und C/D (oder B nach Stromsperre)', 'wie 9, beim Start blinkend',
	'A/B ohne Fehler, PWM aus', 'Fahrzeug pausiert (B mit PWM beim Laden)'];
const IN_CODES = ['keine', 'EN Freigabe (Dauersignal)', 'XR Verfügbarkeit', 'LD Verriegelungsrückmeldung (Dauersignal)',
	'ML Verriegelungswunsch (Dauersignal)', 'Schützrückmeldung Schließer (NO)', 'Schützrückmeldung Öffner (NC)',
	'5-%-Modus', ...[6, 10, 13, 16, 20, 32, 63, 70].map((a) => 'Stromgrenze ' + a + ' A'),
	'EN Freigabe (Taster)', 'ML Verriegelungswunsch (Taster)', 'EN Freigabe (wie 1)',
	'Maximalstrom, Vorgabe der Schnittstelle ignorieren', 'Pause (Stromsperre)', 'Fehlereingang',
	'LD Verriegelungsrückmeldung (Impuls)'];
const PARAM_OPTS = {
	contactor_monitor: ['aus', 'Spannung am Ladepunkt (Sense)', 'Rückmeldekontakt Schließer (NO)',
		'Rückmeldekontakt Öffner (NC)', 'Energiezähler'],
	wakeup_mode: ['einmal je Steckvorgang', 'auch nach Stromsperre'],
};
const paramOpts = (name) => name.startsWith('out_function_') ? OUT_CODES
	: name.startsWith('in_function_') ? IN_CODES : PARAM_OPTS[name];

// Begriffe: Erklaerung beim Zeigen (abbr) und als aufklappbare Liste
const TERMS = [
	['LD', 'Digitaleingang, werkseitig Rückmeldung der Steckerverriegelung'],
	['EN', 'Digitaleingang, werkseitig Freigabe (z. B. Schlüsselschalter, mit D7)'],
	['ML', 'Digitaleingang, werkseitig Verriegelungswunsch (mit D9)'],
	['XR', 'Digitaleingang, werkseitig Verfügbarkeit (mit D8)'],
	['IN', 'Digitaleingang, werkseitig Stromgrenze 16 A'],
	['ER', 'Digitalausgang, werkseitig Fehler'],
	['LR', 'Digitalausgang, werkseitig Verriegelungsanforderung'],
	['VR', 'Digitalausgang, werkseitig Fahrzeug lädt (C oder D)'],
	['CR', 'Digitalausgang, werkseitig bereit (A oder B ohne Fehler; grüner Ring der wallbe Eco 2.0)'],
	['CP', 'Control Pilot: Signalleitung zum Fahrzeug; Status A kein Fahrzeug, B angeschlossen, C lädt, D lädt mit Belüftung, E Fehler, F nicht verfügbar'],
	['PWM', 'Rechtecksignal auf CP; der Tastgrad gibt dem Fahrzeug den erlaubten Strom vor'],
	['PP', 'Proximity Pilot: Widerstand im Stecker, kodiert die Belastbarkeit des Ladekabels'],
	['RCM', 'Fehlerstromüberwachung'],
	['NO', 'Schließer (normally open)'],
	['NC', 'Öffner (normally closed)'],
	['D1..D10', 'DIP-Schalter der Steuerung (Betriebsart), z. B. D7 Freigabe über EN, D8 Verfügbarkeit über XR, D9 Verriegelung über ML, D10 Steuerung über die Schnittstelle'],
	['S0..S10', 'Zustände der Ladelogik, z. B. S1 Bereit, S6 Laden, S10 nicht verfügbar'],
];
const TERM_RE = /\b(LD|EN|ML|XR|IN|ER|LR|VR|CR|CP|PWM|PP|RCM|NO|NC|D(?:10|[1-9])|S(?:10|[0-9]))\b/g;
const termOf = (w) => (TERMS.find(([k]) => k === w) || TERMS.find(([k]) =>
	k.includes('..') && k[0] === w[0] && /^[DS]\d/.test(w)) || [])[1];
function Terms({ text }) {
	const out = [];
	let last = 0;
	for (const m of text.matchAll(TERM_RE)) {
		const t = termOf(m[1]);
		if (!t) continue;
		out.push(text.slice(last, m.index), html`<abbr title=${t}>${m[1]}</abbr>`);
		last = m.index + m[1].length;
	}
	out.push(text.slice(last));
	return out;
}
function Glossary() {
	return html`<details class="card terms"><summary>Begriffe</summary><table>
		${TERMS.map(([k, t]) => html`<tr><td><b>${k}</b></td><td>${t}</td></tr>`)}</table></details>`;
}

// Klemmen in Bitreihenfolge der Statuswerte inputs/outputs
const DINS = ['LD', 'EN', 'ML', 'XR', 'IN'];
const DOUTS = ['ER', 'LR', 'VR', 'CR'];
const MQTT_STATES = ['aus', 'nicht verbunden', 'verbunden', 'vom Broker abgelehnt'];
// Wert zur Kennung oder null (nicht vorhanden, ungueltig, veraltet)
const mval = (m, id) => {
	if (!m || !m.ids || !m.values) return null;
	const i = m.ids.indexOf(id);
	return i < 0 || m.values[i] === null || m.values[i] === undefined ? null : m.values[i];
};

// ------------------------------------------------------------ Live-Daten

// WebSocket /ws; schliesst der Server sofort (z. B. Browser sendet keine
// Anmeldung beim Aufbau), wird stattdessen alle 2 s abgefragt und alle 30 s
// erneut ein WebSocket versucht. Die Steuerung sendet evse/state mindestens alle
// 2 s; ohne Daten seit OFFLINE_MS gilt die Verbindung als getrennt.
const OFFLINE_MS = 5000;

function useLive() {
	const [state, setState] = useState(null);
	const [ext, setExt] = useState(null);
	const [limits, setLimits] = useState(null); // Topic evse/limits
	const [mode, setMode] = useState(null); // 'live' (WebSocket) oder 'poll'
	const [online, setOnline] = useState(null); // null = noch keine Antwort
	const [events, setEvents] = useState([]); // Topic evse/event (SOLL-ERR-10), juengste zuletzt
	const [meter, setMeter] = useState(null); // meters/0/*: {ids, values, state}; null = kein Zaehler

	useEffect(() => {
		let ws = null, timer = null, retry = null, stop = false, busy = false, lastOk = 0;
		const ok = () => { lastOk = Date.now(); setOnline(true); };
		const get = (path) => api(path, { signal: AbortSignal.timeout(OFFLINE_MS - 1000) });
		const poll = async () => {
			if (busy) return;
			busy = true;
			try {
				setState(await get('/evse/state'));
				ok();
				setExt(await get('/evse/external_current'));
				setLimits(await get('/evse/limits'));
			} catch (e) { /* naechster Versuch */ }
			try {
				const st = await get('/meters/0/state');
				const ids = await get('/meters/0/value_ids');
				setMeter({ ids, values: await get('/meters/0/values'), state: st });
			} catch (e) { if (e.status === 404) setMeter(null); }
			busy = false;
		};
		const startPoll = () => {
			if (timer) return;
			setMode('poll');
			poll();
			timer = setInterval(poll, 2000);
		};
		const later = (ms) => { clearTimeout(retry); retry = setTimeout(connect, ms); };
		// Verbindung verloren: kurzlebig oder ohne Daten -> Abfrage, sonst bald neu verbinden
		const lost = (opened, got) => {
			ws = null;
			if (stop) return;
			if (!got || Date.now() - opened < 3000) { startPoll(); later(30000); } else later(3000);
		};
		const connect = () => {
			if (ws || document.hidden || authLost) return;
			if (quiet) { later(3000); return; }
			const opened = Date.now();
			let got = false;
			const w = ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
			w.onmessage = (ev) => {
				if (!got && timer) { clearInterval(timer); timer = null; }
				got = true;
				ok();
				setMode('live');
				for (const line of ev.data.split('\n')) {
					if (!line.trim()) continue;
					const m = JSON.parse(line);
					if (m.topic === 'evse/state') setState(m.payload);
					if (m.topic === 'evse/external_current') setExt(m.payload);
					if (m.topic === 'evse/limits') setLimits(m.payload);
					if (m.topic === 'evse/event') setEvents((l) => l.concat([m.payload]).slice(-40));
					if (m.topic === 'meters/0/value_ids') setMeter((o) => ({ ...o, ids: m.payload }));
					if (m.topic === 'meters/0/values') setMeter((o) => ({ ...o, values: m.payload }));
					if (m.topic === 'meters/0/state') setMeter((o) => ({ ...o, state: m.payload }));
				}
			};
			w.onclose = () => { if (ws === w) lost(opened, got); };
			w.drop = () => { w.onclose = null; w.close(); lost(opened, got); };
		};
		// Im Hintergrund weder WebSocket noch Abfrage (useEvery); sichtbar wieder verbinden
		const vis = () => {
			if (document.hidden) {
				clearInterval(timer); timer = null; clearTimeout(retry);
				if (ws) { const w = ws; ws = null; w.onclose = null; w.close(); }
			} else if (!ws && !timer) {
				lastOk = Date.now();
				connect();
			}
		};
		document.addEventListener('visibilitychange', vis);
		// Ein haengender WebSocket (Kabel gezogen) meldet sich nicht von selbst
		const watch = setInterval(() => {
			if (document.hidden || !lastOk || Date.now() - lastOk < OFFLINE_MS) return;
			setOnline(false);
			if (ws && ws.readyState === WebSocket.OPEN) ws.drop();
		}, 1000);
		if (!document.hidden) connect();
		return () => {
			stop = true; if (ws) ws.close(); clearInterval(timer); clearInterval(watch); clearTimeout(retry);
			document.removeEventListener('visibilitychange', vis);
		};
	}, []);
	return { state, ext, mode, online, setExt, events, limits, meter };
}

// ------------------------------------------------------------ Bausteine

function Card({ title, children }) {
	return html`<section class="card"><h2>${title}</h2>${children}</section>`;
}

function Msg({ m }) {
	if (!m) return null;
	return html`<div class="msg ${m.ok ? 'ok' : 'bad'}">${m.text}</div>`;
}

// ------------------------------------------------------------ Ereignisse, Ereignisprotokoll

// Resetgrund und genauerer Ausloeser (SOLL-RT-14), Texte fuer Protokoll und System
const RESET = { power_on: 'Einschalten', user_restart: 'Neustart auf Anforderung', update: 'Firmware-Update',
	factory_reset: 'Werksreset', reset_pin: 'Reset-Taster', power_loss: 'Netzausfall', brownout: 'Spannungseinbruch',
	watchdog: 'Watchdog', window_watchdog: 'Watchdog', supervision_limit: 'Überwachung',
	interface_hang: 'Schnittstelle hing', fault: 'Programmfehler', software: 'Software', low_power: 'Energiesparen',
	unknown: 'unbekannt' };
const RESET_DETAIL = { charger_thread: 'Ladelogik reagierte nicht', measurement_blocks: 'Messung blieb aus',
	storage_thread: 'Speicher-Thread', websocket_thread: 'WebSocket-Thread', system_workqueue: 'System-Workqueue',
	http_server: 'HTTP-Server', fault: 'Prozessorausnahme' };
const resetText = (r, d) => (RESET[r] || r) + (d ? ' (' + (RESET_DETAIL[d] || d) + ')' : '');

function evText(e) {
	switch (e.type) {
	case 'state': return 'Zustand ' + (STATES[e.from] || e.from) + ' → ' + (STATES[e.to] || e.to);
	case 'error': return [e.set.length && 'Fehler: ' + e.set.join(', '),
		e.cleared.length && 'behoben: ' + e.cleared.join(', ')].filter(Boolean).join('; ');
	case 'lock': return 'Verriegelung: ' + (LOCK[e.lock_state] || e.lock_state);
	case 'contactor': return 'Schütz ' + (e.on ? 'ein' : 'aus');
	case 'meter': return 'Zähler ' + (METER_STATUS[e.status] || e.status) +
		(e.energy_decreased ? ', Zählerstand gesunken' : '');
	case 'update': return 'Firmware-Update ' + (e.ok ? 'erfolgreich' : 'fehlgeschlagen');
	case 'boot': return 'Start: ' + resetText(e.reason, e.detail) + (e.pc ? ', PC ' + e.pc : '');
	}
	return e.type;
}

// Vorgeschichte aus GET /system/log (SOLL-ERR-11/12, auch aus frueheren Starts), danach live
// ueber den WebSocket; ohne WebSocket alle 5 s neu abfragen. Zeiten: mit Uhrzeit der Steuerung
// (wall_ms) genau; sonst fuer den laufenden Start ms seit Start, umgerechnet ueber den
// Startzeitpunkt in Browserzeit (bei jedem Abruf und mindestens jede Minute ueber /system/info,
// ungefaehr); Eintraege frueherer Starts ohne Uhrzeit haben keine.
function EventLog({ live, all }) {
	const [log, setLog] = useState(null);
	const [off, setOff] = useState(null);
	const [boot, setBoot] = useState(0);
	const [synced, setSynced] = useState(false);
	const [err, setErr] = useState(null);
	const [msg, setMsg] = useState(null);
	const load = async () => {
		try {
			const l = await api('/system/log');
			const [i, at] = await timed('/system/info');
			// mit Zeitserver die Uhr der Steuerung, sonst Browserzeit minus Laufzeit (SOLL-TIME-03)
			setOff(i.time ? i.time.time_ms - i.uptime_ms : at - i.uptime_ms);
			setSynced(!!i.time);
			setBoot(l.boot);
			setLog(l.entries);
			setErr(null);
		} catch (e) { setErr(e.message); }
	};
	const polling = live.mode !== 'live';
	useEvery(load, polling ? 5000 : 60000, [polling]);
	if (!log) return err ? html`<${Card} title="Ereignisse"><p class="bad">${err}</p><//>` : null;
	// SOLL-ERR-13: was vor dem Loeschen live ankam, gehoert nicht mehr dazu
	const cut = log.filter((x) => x.kind === 'cleared' && x.boot === boot).map((x) => x.t_ms).pop() ?? -1;
	const known = Math.max(0, ...log.filter((x) => x.kind === 'event').map((x) => x.event.seq));
	let list = log.concat(live.events.filter((e) => e.seq > known && e.t_ms > cut)
		.map((e) => ({ kind: 'event', t_ms: e.t_ms, boot, event: e })));
	if (!all) list = list.filter((x) => x.kind === 'event').slice(-8);
	const today = new Date().toDateString();
	const fmtTime = (ms) => {
		const d = new Date(ms);
		return d.toDateString() === today ? d.toLocaleTimeString('de-DE') : d.toLocaleString('de-DE');
	};
	const time = (x) => (x.wall_ms ? fmtTime(x.wall_ms) : x.boot === boot ? fmtTime(off + x.t_ms) : 'unbekannte Zeit');
	const text = (x) => (x.kind === 'event' ? evText(x.event) : x.kind === 'cleared' ? 'Ereignisprotokoll gelöscht von ' + x.addr
		: 'Anmeldung fehlgeschlagen von ' + x.addr + (x.count > 1 ? ' (' + x.count + '×)' : ''));
	const clear = async () => {
		if (!await ask('Alle Einträge des Ereignisprotokolls löschen? Das Löschen selbst bleibt als Eintrag stehen.', 'Löschen')) return;
		try {
			await post('/system/log/clear', {});
			setMsg(null);
			await load();
		} catch (e) { setMsg({ ok: false, text: e.message }); }
	};
	return html`<${Card} title=${all ? 'Ereignisprotokoll' : 'Letzte Ereignisse'}>
		${list.length === 0 ? html`<p class="muted">Keine Einträge.</p>` : html`<table>
			${list.slice().reverse().map((x) => html`<tr>
				<td class="num muted">${time(x)}</td>
				<td class=${x.kind === 'event' ? (x.event.type === 'error' && x.event.set.length ? 'bad' : '') : 'warn'}>${text(x)}</td>
			</tr>`)}
		</table>`}
		${all && html`<p class="muted msg">Letzte 48 Einträge, auch über Neustarts hinweg (nicht über einen Stromausfall). ${synced
			? 'Uhrzeiten vom Zeitserver.' : 'Ohne Zeitserver sind Uhrzeiten auf wenige Sekunden genau; Einträge früherer Starts haben keine (unbekannte Zeit).'}</p>`}
		${all && html`<div class="row"><button onClick=${clear}>Protokoll löschen</button></div>`}
		${msg && html`<${Msg} m=${msg} />`}
	<//>`;
}

// ------------------------------------------------------------ Uebersicht

// Ladestrom (SOLL-API-32): Vorgabe, Grenzen, erlaubter Strom (Tastgrad) und mit
// Zaehler der Messwert (hoechste Phase, nur Anzeige).
const LIMIT_TEXT = { external: 'Vorgabe', hardware: 'Maximum Drehschalter', cable: 'Kabel', input: 'Digitaleingang' };

function measured(meter) {
	const ph = [13, 17, 21].map((id) => mval(meter, id)).filter((v) => v !== null);
	return ph.length ? Math.max(...ph) * 1000 : null;
}

// Zeile unter dem Ring bzw. der Tabelle: was gerade begrenzt. @return [Text, CSS-Klasse]
function limitLine(l, ring) {
	if (l.limited_by === 'pwm5') return ['5-%-Modus (digitale Kommunikation)', ''];
	if (l.limited_by === 'blocked') {
		const off = l.external === 0 && !l.external_ignored;
		if (ring && off) return ['', '']; // zeigen Stepper und Schalter
		return [off ? 'Vorgabe: Laden aus' : 'Laden gesperrt', 'bad'];
	}
	const by = l.limited_by;
	// Am Ring: begrenzt die Vorgabe, steht der Wert schon darunter (Stepper)
	if (ring && by === 'external' && !l.external_ignored) return ['', ''];
	const t = 'begrenzt durch ' + (LIMIT_TEXT[by] || by) + ' (' + amps(by === 'external' ? l.external : l[by]) + ')';
	return [t + (l.external_ignored ? ' · Vorgabe ignoriert (Digitaleingang)' : ''), by === 'external' ? '' : 'warn'];
}

// Ring ueber 270 Grad von 0 bis zum Maximum (Drehschalter bzw. abgesenkt)
const GR = 110, GX = 150, GY = 152;
const gxy = (a, r) => [GX + r * Math.cos(a * Math.PI / 180), GY + r * Math.sin(a * Math.PI / 180)];
const gpt = (a, r) => gxy(a, r).map((v) => v.toFixed(1)).join(' ');

function Gauge({ l, meter }) {
	const max = l.hardware / 1000 || 32;
	const ang = (a) => 135 + 270 * Math.min(Math.max(a, 0), max) / max;
	const arc = (a0, a1, r) => `M${gpt(ang(a0), r)} A${r} ${r} 0 ${ang(a1) - ang(a0) > 180 ? 1 : 0} 1 ${gpt(ang(a1), r)}`;
	const ticks = [0, 6, 10, 16, 20, 25, 32, 40, 63].filter((t) => t < max - 1.5).concat([max]);
	const ist = measured(meter), allowed = l.allowed / 1000;
	const p = mval(meter, 74);
	const marks = ['cable', 'input'].filter((k) => l[k] > 0 && l[k] < l.hardware);
	const set = l.external_ignored ? null : l.external / 1000;
	const [line, cls] = limitLine(l, true);
	return html`<div class="gauge">
		<svg viewBox="0 0 300 262" role="img" aria-label="Ladestrom">
			<path class="g-bg" d=${arc(0, max, GR)} />
			<path class="g-low" d=${arc(0, Math.min(6, max), GR)} />
			${allowed > 0 && html`<path class="g-on" d=${arc(0, allowed, GR)} />`}
			${ist > 0 && html`<path class="g-ist" d=${arc(0, ist / 1000, GR - 20)} />`}
			${ticks.map((t) => html`<g>
				<path class="g-tick" d=${'M' + gpt(ang(t), GR + 13) + ' L' + gpt(ang(t), GR + 18)} />
				<text class="g-tl" x=${gxy(ang(t), GR + 30)[0]} y=${gxy(ang(t), GR + 30)[1] + 4}>${t}</text></g>`)}
			${marks.map((k) => html`<path class=${'g-lim' + (l.limited_by === k ? ' act' : '')}
				d=${'M' + gpt(ang(l[k] / 1000), GR - 11) + ' L' + gpt(ang(l[k] / 1000), GR + 11)} />`)}
			${set !== null && html`<circle class=${'g-set' + (set === 0 ? ' off' : '')} r="10"
				cx=${gxy(ang(set), GR)[0]} cy=${gxy(ang(set), GR)[1]} />`}
			<text class="g-big" x=${GX} y=${GY - 8}>${amps(ist !== null ? ist : l.allowed)}</text>
			<text class="g-cap" x=${GX} y=${GY + 16}>${ist !== null ? 'Messwert' : 'erlaubt'}</text>
			<text class="g-sub" x=${GX} y=${GY + 38}>${ist !== null
				? (p !== null ? num(p / 1000, 1) + ' kW · ' : '') + 'erlaubt ' + amps(l.allowed)
				: meter ? 'kein gültiger Messwert' : ''}</text>
		</svg>
		${line && html`<p class=${'gline ' + cls}>${line}</p>`}
	</div>`;
}

// Bedienung unter dem Ring (Nutzer 2026-11-12, Entwurf A): Stepper fuer die Vorgabe (nur 6 A bis
// Maximum, nie aus), feste Werte als Segmentauswahl mit "Aus" (Vorgabe 0) vorn, rot und abgetrennt
// (Nutzer 2026-11-14, Entwurf B+D)
function CurrentControl({ ext, setExt, limits, meter }) {
	const [msg, setMsg] = useState(null);
	if (!limits) return null;
	const max = limits.hardware / 1000 || 32;
	const ma = ext ? ext.current : 0;
	// Anzeige hoechstens das Maximum: ab Werk steht die Vorgabe auf 80 A (= keine Einschraenkung)
	const cur = Math.min(ma / 1000, max);
	const on = ma > 0;
	const send = async (a) => {
		try {
			setExt(await post('/evse/external_current', { current: Math.round(a * 1000) }));
			setMsg(null);
		} catch (e) { setMsg({ ok: false, text: e.message }); }
	};
	return html`<section class="card wide"><h2>Ladestrom</h2>
		<${Gauge} l=${limits} meter=${meter} />
		<div class="stepper" aria-label="Vorgabe">
			<button class="round" aria-label="weniger" onClick=${() => send(cur <= 6 ? 6 : Math.ceil(cur) - 1)}>−</button>
			<b class=${on ? '' : 'bad'}>${on ? amps(cur * 1000) : 'aus'}</b>
			<button class="round" aria-label="mehr" onClick=${() => send(cur < 6 ? 6 : Math.min(Math.floor(cur) + 1, max))}>+</button>
		</div>
		<div class="seg">
			<button class=${'off' + (on ? '' : ' on')} onClick=${() => send(0)}><svg viewBox="0 0 16 16"
				aria-hidden="true"><path d="M8 1.5v6M4.5 3.8a5.5 5.5 0 1 0 7 0" /></svg>Aus</button>
			${[6, 10, 16, 32].filter((a) => a <= max).map((a, k, all) =>
			html`<button class=${cur === a ? 'on' : ''} onClick=${() => send(a)}>${a}${k === all.length - 1 ? ' A' : ''}</button>`)}</div>
		<${Msg} m=${msg} />
		<p class="muted msg center">Ein Energiemanagement kann die Vorgabe überschreiben.</p>
	</section>`;
}

// Status: dieselben Werte als Zahlen
function CurrentTable({ l, meter }) {
	// welche Eingaenge eine Stromgrenze tragen (Eingangscodes 8..15), einmal beim Oeffnen
	const [ins, setIns] = useState('');
	useEffect(() => {
		api('/evse/params').then((v) => setIns(DINS.filter((n) => {
			const c = v['in_function_' + n.toLowerCase()];
			return c >= 8 && c <= 15;
		}).join(', '))).catch(() => {});
	}, []);
	if (!l) return null;
	const ist = measured(meter);
	const rows = [
		['external', 'Vorgabe', l.external_ignored ? 'ignoriert (Digitaleingang)' : l.external ? amps(l.external) : 'Laden aus'],
		['hardware', 'Maximum Drehschalter', amps(l.hardware)],
		['cable', 'Kabel', l.cable ? amps(l.cable) : '–'],
		['input', 'Stromgrenze über Digitaleingang' + (ins ? ' ' + ins : ''), l.input ? amps(l.input) : '–'],
	];
	return html`<${Card} title="Ladestrom"><table>
		${rows.map(([k, t, v]) => {
			const act = l.limited_by === k && k !== 'external';
			return html`<tr class=${act ? 'act' : ''}><td>${t}</td><td class="num">${v}${act ? ' · begrenzt' : ''}</td></tr>`;
		})}
		<tr><td><b>Erlaubt</b></td><td class="num"><b>${amps(l.allowed)}</b></td></tr>
		${meter && html`<tr><td>Messwert (höchste Phase)</td><td class="num">${ist !== null ? amps(ist) : 'ungültig'}</td></tr>`}
	</table><p class=${'msg ' + limitLine(l)[1]}>${limitLine(l)[0]}</p><//>`;
}

function Overview({ live }) {
	const s = live.state;
	if (!s) return html`<p class="muted">Warte auf Daten …</p>`;
	return html`<div class="cards">
		<${StatusBar} s=${s} m=${live.meter} />
		<${CurrentControl} ext=${live.ext} setExt=${live.setExt} limits=${live.limits} meter=${live.meter} />
	</div><${EventLog} live=${live} />`;
}

// Statusleiste (Nutzer 2026-11-12, Entwurf V1): Zustand mit Punkt, daneben nur, was er nicht
// schon sagt; bei Fehler rot mit Ursache; rechts mit Zaehler Leistung und Zaehlerstand. Der
// erlaubte Strom steht im Ring, das Schuetz folgt aus dem Zustand.
const ERR_SHORT = ['', 'Fehler', 'Schalter- oder Konfigurationsfehler', 'Fehlerstrom (RCM)', 'Schützfehler',
	'Kommunikationsfehler'];
const LOCK_NOTE = ['', '', 'verriegelt …', 'verriegelt', 'entriegelt …', 'Verriegelung gestört'];

function StatusBar({ s, m }) {
	const err = s.error_state || s.charger_state === 4;
	// RCM-TRIP meldet die WARP-Schnittstelle als Fehlerstrom; die Fehlerliste unterscheidet.
	// Nur solange ein Fehlerstrom gemeldet wird: sofort und alle 10 s
	const [trip, setTrip] = useState(false);
	useEffect(() => {
		setTrip(false);
		if (s.error_state !== 3) return undefined;
		const load = () => api('/evse/errors')
			.then((d) => setTrip(d.active.length === 1 && d.active[0] === 'RCM-TRIP'))
			.catch(() => { /* bleibt Fehlerstrom */ });
		load();
		const t = setInterval(load, 10000);
		return () => clearInterval(t);
	}, [s.error_state]);
	const dot = err ? 'bad' : s.charger_state === 3 ? 'ok' : s.charger_state ? 'acc' : '';
	const title = err ? (trip ? 'Schutzpfad ausgelöst' : ERR_SHORT[s.error_state] || 'Fehler')
		: CHARGER[s.charger_state] || '?';
	const notes = [];
	if (s.charger_state === 1) notes.push('Freigabe fehlt (Schlüssel oder Energiemanagement)');
	if (s.iec61851_state === 3) notes.push('Fahrzeug fordert Lüftung');
	if (trip) notes.push('kein Fehlerstrom erkannt, vermutlich eine Störung');
	if (LOCK_NOTE[s.lock_state]) notes.push(LOCK_NOTE[s.lock_state]);
	const p = m ? mval(m, 74) : null, e = m ? mval(m, 209) : null;
	const st = m ? (m.state ? m.state.status : 'connecting') : null;
	return html`<section class=${'card wide sbar' + (err ? ' err' : '')}>
		<div class="sb-main">
			<span class=${'big ' + (err ? 'bad' : '')}><i class=${'dot ' + dot}></i>${title}</span>
			${(notes.length > 0 || err) && html`<span class="muted">${notes.join(' · ')}${err
				? html`${notes.length ? ' · ' : ''}<a href="#/status">Details unter Status</a>` : ''}</span>`}
		</div>
		${m && html`<div class="sb-meter">
			${st !== 'ok' && html`<span class="warn msg">Zähler ${METER_STATUS[st] || st}</span>`}
			<span><small>Leistung</small><b>${p === null ? '–' : num(p / 1000, 2) + ' kW'}</b></span>
			<span><small>Zählerstand</small><b>${e === null ? '–' : num(e, 1) + ' kWh'}</b></span>
		</div>`}
	</section>`;
}

// Status: alle Messwerte und Fehlerzaehler (SOLL-MTR-15)
function Meter({ m }) {
	if (!m) return null;
	const s = m.state || {};
	const cnt = ['requests', 'responses', 'timeouts', 'frame_errors', 'exceptions', 'implausible', 'sets'];
	return html`<${Card} title="Zähler (nur Anzeige)">
		<p class=${s.status === 'ok' ? 'muted' : 'warn'}>${(METER_TYPES[s.type] || '?') + ', ' +
			(METER_STATUS[s.status] || s.status || '…') + (s.age_ms >= 0 ? ', letzter Satz vor ' +
			num(s.age_ms / 1000, 1) + ' s' : '')}</p>
		<table>
			${(m.ids || []).map((id) => {
				const v = mval(m, id), d = MV[id] || [String(id), '', 3];
				return html`<tr><td>${d[0]}</td><td class="num">${v === null ? 'ungültig' : num(v, d[2]) + ' ' + d[1]}</td></tr>`;
			})}
		</table>
		<p class="muted msg">${cnt.map((k) => k + ' ' + (s[k] || 0)).join(' · ') +
			(s.last_exception ? ' · letzte Ausnahme ' + s.last_exception : '')}</p>
	<//>`;
}

// ------------------------------------------------------------ Parameter, Fehler, System

function fmt(name, v) {
	if (name === 'state') return STATES[v] || v;
	if (name === 'cp_status' || name === 'cp_raw') return 'ABCDEF'[v] || v;
	if (name === 'errors' || name === 'errors_seen') return errText(v);
	if (name === 'dip_override') return dipText(v) + ' (0x' + v.toString(16) + ')';
	return v;
}

// eingeschaltete DIP-Schalter, z. B. "D1, D2, D4"
const dipText = (v) => [...Array(10).keys()].filter((i) => (v >> i) & 1).map((i) => 'D' + (i + 1)).join(', ') || 'keiner';

function ParamRow({ p, value, onSaved }) {
	const [edit, setEdit] = useState('');
	const [msg, setMsg] = useState(null);
	const writable = p.kind !== 'status';
	const opts = paramOpts(p.name);
	const bool = !opts && writable && p.min === 0 && p.max === 1;
	const save = async () => {
		if (edit === '') return;
		try {
			await post('/evse/params', { [p.name]: Number(edit) });
			setMsg({ ok: true, text: p.kind === 'config' ? 'gespeichert' : 'gesetzt' });
			setEdit('');
			onSaved();
		} catch (e) {
			const t = e.body && e.body.errors ? e.body.errors[p.name] : e.message;
			setMsg({ ok: false, text: t });
		}
	};
	return html`<tr>
		<td title=${p.name}><${Terms} text=${opts ? p.help.split(':')[0] : p.help} />${p.field ? html`<div class="muted msg">Feld ${p.field}</div>` : ''}</td>
		<td class="num">${value === undefined ? '–' : opts ? value
			: bool ? (value ? 'ja' : 'nein') : fmt(p.name, value) + ' ' + p.unit}</td>
		<td class="num hide-s muted">${writable && !bool && !opts ? p.min + '…' + p.max : ''}</td>
		<td>${writable && html`<div class="row edit">
			${opts ? html`<select value=${edit === '' ? value : edit} onChange=${(e) => setEdit(e.target.value)}>
					${opts.map((t, i) => html`<option value=${i}>${i} – ${t}${i === p.default ? ' (Werk)' : ''}</option>`)}</select>`
				: bool ? html`<input type="checkbox" checked=${edit === '' ? !!value : edit === '1'}
					onChange=${(e) => setEdit(e.target.checked ? '1' : '0')} />`
				: html`<input value=${edit} placeholder=${String(p.default)} onInput=${(e) => setEdit(e.target.value)}
					onKeyDown=${(e) => e.key === 'Enter' && save()} />`}
			<button onClick=${save}>OK</button></div><${Msg} m=${msg} />`}</td>
	</tr>`;
}

function Params({ kinds }) {
	const [info, setInfo] = useState(null);
	const [vals, setVals] = useState({});
	const [err, setErr] = useState(null);
	const load = async () => {
		try { setVals(await api('/evse/params')); } catch (e) { /* Verbindung zeigt der Kopf */ }
	};
	useEffect(() => { api('/evse/param_info').then(setInfo).catch((e) => setErr(e.message)); }, []);
	useEvery(load, 2000);
	if (err) return html`<p class="bad">${err}</p>`;
	if (!info) return html`<p class="muted">Lade …</p>`;
	const groups = [['config', 'Konfiguration (gespeichert)'], ['runtime', 'Laufzeitwerte (nicht gespeichert)'],
		['status', 'Ladelogik']];
	return groups.filter(([k]) => kinds.includes(k)).map(([k, t]) => html`<${Card} title=${t}><table>
		<tr><th>Parameter</th><th>Wert</th><th class="hide-s">${k !== 'status' ? 'Bereich' : ''}</th><th>${k !== 'status' ? 'Neu' : ''}</th></tr>
		${info.filter((p) => p.kind === k).map((p) => {
			// Bitmasken der Klemmen als eine Zeile je Ein-/Ausgang
			const bits = p.name === 'inputs' ? ['Eingang', DINS] : p.name === 'outputs' ? ['Ausgang', DOUTS] : null;
			// DIP-Schalter (wirksame Stellung aus dip_override) gleich unter dem Drehschalter
			if (p.name === 'rotary') {
				return [html`<${ParamRow} key=${p.name} p=${p} value=${vals[p.name]} onSaved=${load} />`,
					html`<tr key="dip"><td title="dip_override"><${Terms} text="DIP-Schalter an" /></td>
						<td class="num">${vals.dip_override === undefined ? '–' : dipText(vals.dip_override)}</td><td class="hide-s"></td><td></td></tr>`];
			}
			if (!bits) return html`<${ParamRow} key=${p.name} p=${p} value=${vals[p.name]} onSaved=${load} />`;
			const v = vals[p.name];
			return bits[1].map((n, i) => html`<tr key=${p.name + i}><td title=${p.name + ' Bit ' + i}><${Terms} text=${bits[0] + ' ' + n} /></td>
				<td class="num">${v === undefined ? '–' : (v >> i) & 1 ? 'an' : 'aus'}</td><td class="hide-s"></td><td></td></tr>`);
		})}
	</table><//>`).concat(html`<${Glossary} />`);
}

function Errors() {
	const [d, setD] = useState(null);
	const [msg, setMsg] = useState(null);
	const load = () => api('/evse/errors').then(setD).catch(() => { /* Verbindung zeigt der Kopf */ });
	useEvery(load, 3000);
	const ack = async () => {
		try {
			const r = await post('/evse/errors/ack', {});
			setMsg({ ok: true, text: r.acknowledged ? 'Schützfehler quittiert' : 'Nichts zu quittieren' });
			load();
		} catch (e) { setMsg({ ok: false, text: e.message }); }
	};
	if (!d) return null;
	const age = (ms) => (ms < 60000 ? Math.round(ms / 1000) + ' s' : Math.round(ms / 60000) + ' min');
	return html`<${Card} title="Fehler">
		<p>Aktiv: <b class=${d.active.length ? 'bad' : 'ok'}>${d.active.join(', ') || 'keine'}</b></p>
		<p class="muted msg">Seit Start: ${d.seen.join(', ') || 'keine'}. Fehler löschen sich nach ihrer
			Regel selbst; nur der Schützfehler wird quittiert.</p>
		<div class="row actions"><button onClick=${ack}>Schützfehler quittieren</button></div>
		<${Msg} m=${msg} />
		${d.history.length > 0 && html`<table>
			<tr><th>vor</th><th>Zustand</th><th>neu</th><th>gelöscht</th></tr>
			${d.history.map((h) => html`<tr><td class="num">${age(h.age_ms)}</td>
				<td>${STATES[h.state] || h.state}</td><td class="bad">${h.set.join(', ')}</td>
				<td class="ok">${h.cleared.join(', ')}</td></tr>`)}
		</table>`}
		${d.truncated && html`<p class="muted msg">Ältere Einträge: Shell "errors".</p>`}
	<//>`;
}

// Neustart (SOLL-API-31): ein laufender Ladevorgang endet geordnet
async function restart(setMsg) {
	if (!await ask('Steuerung neu starten? Ein laufender Ladevorgang wird beendet.', 'Neu starten')) return;
	try {
		await post('/system/restart', {});
		setMsg({ ok: true, text: 'Neustart (laufendes Laden endet geordnet) … Seite lädt in 25 s neu' });
		setTimeout(() => location.reload(), 25000);
	} catch (e) { setMsg({ ok: false, text: e.message }); }
}

// Einstellungen Netzwerk, MQTT, Zaehler: Teil von /system/config nach Namensanfang
const SYS_PARTS = {
	netzwerk: ['Netzwerk', ['net_', 'ntp_']],
	mqtt: ['MQTT', ['mqtt_']],
	modbus: ['Modbus TCP', ['modbus_']],
	zaehler: ['Zähler (nur Anzeige)', ['meter_']],
	temperatur: ['Prozessortemperatur', ['mcu_']],
};

function ModbusInfo() {
	return html`<p class="muted">Modbus TCP auf Port 502 mit der Registertabelle der wallbe Eco 2.0,
		z. B. für die evcc-Vorlage <code>wallbe</code>, Home Assistant oder ioBroker mit Modbus-Verbindung.
		Für evcc mit der Vorlage <code>tinkerforge-warp-ws</code> nicht nötig: Die WARP-Schnittstelle ist
		immer an. Über Modbus lassen sich wie im Original Freigabe, Ladestrom, Steuerwerte und
		Einstellungen schreiben (Netzwerk wirkt nach einem Neustart); Neustart, Werksreset und
		Anmeldedaten nicht.</p>
		<p class="warn">Modbus TCP kennt keine Anmeldung. Nur in einem vertrauenswürdigen Netz einschalten.</p>`;
}

function SysConfig({ part }) {
	const [title, prefixes] = SYS_PARTS[part];
	const [cfg, setCfg] = useState(null);
	const [info, setInfo] = useState([]);
	const [edit, setEdit] = useState({});
	const [msg, setMsg] = useState(null);
	const load = () => api('/system/config').then(setCfg).catch((e) => setMsg({ ok: false, text: e.message }));
	useEffect(() => {
		api('/system/config_info').then(setInfo).catch(() => {});
		load();
	}, []);
	if (!cfg) return null;
	const codes = new Set(info.filter((p) => p.type === 'code').map((p) => p.name));
	// Zahlen bleiben beim Tippen Text ("-", "-3,"), umgerechnet wird erst beim Speichern;
	// den Abgleich der Prozessortemperatur traegt man in Grad ein (API: 0,1 Grad)
	const TEMP = 'mcu_temp_offset';
	const shown = (n) => (n === TEMP ? (cfg.saved[n] / 10).toLocaleString('de-DE') : cfg.saved[n]);
	const val = (n) => (n in edit ? edit[n] : shown(n));
	const save = async (ev) => {
		ev.preventDefault();
		const body = { ...edit };
		for (const n of Object.keys(body)) {
			if (!codes.has(n)) continue;
			const x = Number(String(body[n]).trim().replace(',', '.'));
			if (String(body[n]).trim() === '' || !Number.isFinite(x)) {
				setMsg({ ok: false, text: (info.find((p) => p.name === n) || {}).help + ': keine Zahl' });
				return;
			}
			if (n === TEMP && Math.abs(x) > 45) {
				setMsg({ ok: false, text: 'Abgleich -45..45 °C' });
				return;
			}
			body[n] = n === TEMP ? Math.round(x * 10) : x;
		}
		try {
			const r = await post('/system/config', body);
			setMsg({ ok: true, text: r.restart_required ? 'Gespeichert – wirkt nach Neustart' : 'Gespeichert' });
			setEdit({});
			load();
		} catch (e) {
			const b = e.body && e.body.errors;
			setMsg({ ok: false, text: b ? Object.entries(b).map(([k, v]) => k + ': ' + v).join('; ') : e.message });
		}
	};
	return html`<${Card} title=${title}>
		${part === 'modbus' && html`<${ModbusInfo} />`}
		<form onSubmit=${save}>
		${info.filter((p) => prefixes.some((x) => p.name.startsWith(x))).map((p) => {
			const set = (v) => setEdit({ ...edit, [p.name]: v });
			const opts = p.name === 'meter_type' ? METER_TYPES : p.name === 'meter_framing' ? FRAMING : null;
			if (p.type === 'bool') {
				return html`<label class="check" title=${p.name}><input type="checkbox" checked=${val(p.name)}
					onChange=${(e) => set(e.target.checked)} />${p.help}</label>`;
			}
			if (p.type === 'secret') {
				return html`<label title=${p.name}>${p.help}<input type="password" value=${edit[p.name] || ''}
					placeholder="unverändert" autocomplete="off" onInput=${(e) => set(e.target.value)} /></label>`;
			}
			if (opts) {
				// Hilfetext "Bezeichnung: Codes ..." -> nur die Bezeichnung, die Codes zeigt die Liste
				return html`<label title=${p.name}>${p.help.split(':')[0]}<select value=${val(p.name)} onChange=${(e) => set(+e.target.value)}>
					${opts.map((t, i) => html`<option value=${i}>${t}</option>`)}</select></label>`;
			}
			// mcu_temp_offset hat ein Vorzeichen, die Zifferntastatur am Handy oft keins
			const num = p.type === 'code' && p.name !== TEMP;
			const help = p.name === TEMP ? 'Abgleich der Prozessortemperatur in °C (-45..45), wird zur Messung addiert' : p.help;
			return html`<label title=${p.name}>${help}<input value=${val(p.name)} inputmode=${num ? 'numeric' : null}
				onInput=${(e) => set(e.target.value)} /></label>`;
		})}
		<div class="row"><button class="primary" type="submit">Speichern</button></div>
		</form>
		<${Msg} m=${msg} />
		${msg && msg.ok && part !== 'temperatur' && part !== 'modbus' && html`<p class="muted msg">Zustand der Verbindung unter
			<a href="#/status">Status → Verbindungen</a>.</p>`}
		${cfg.restart_required && html`<div class="row msg"><span class="warn">Gespeicherte Werte wirken erst
			nach einem Neustart.</span><button onClick=${() => restart(setMsg)}>Jetzt neu starten</button></div>`}
	<//>`;
}

const dur = (ms) => {
	const m = Math.floor(ms / 60000);
	return m < 60 ? m + ' min' : m < 1440 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min'
		: Math.floor(m / 1440) + ' d ' + Math.floor(m % 1440 / 60) + ' h';
};

// Firmware-Update (SOLL-BOOT-30..33). Die Datei bleibt im Browser; die Seite laeuft weiter,
// waehrend die Steuerung an den Original-Bootloader uebergibt. Der antwortet unter derselben
// Adresse auf jedes GET mit HTML (Wallfree immer mit JSON, auch ohne Anmeldung), nimmt die
// Datei als Formular an /upload.cgi an und startet danach die neue Firmware.
const IMAGE_MAX = 0x50000; // Sektor 4..6 (320 KB), mehr loescht der Bootloader nicht
const TAG = 'WALLFREE-IMAGE:';
const SOC_TAG = 'WALLFREE-SOC:'; // Ausfuehrung (Prozessor), fehlt in Abbildern vor 0.3
const SOC_NAME = { stm32f207: 'STM32F207', stm32f437: 'STM32F437' };
const socName = (s) => SOC_NAME[s] || s;
const TRAILER_MAGIC = 0x474D4957; // Anhang des Builds (SOLL-BOOT-35, scripts/image-trailer.py)

// CRC32 (IEEE) wie zlib und die Firmware
function crc32(b) {
	let c = ~0;
	for (let i = 0; i < b.length; i++) {
		c ^= b[i];
		for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xEDB88320 : c >>> 1;
	}
	return (~c >>> 0).toString(16).padStart(8, '0');
}

// Anhang: Kennung, Laenge, CRC32, invertierte Kennung. @return CRC (hex), 'bad' oder null
function trailer(buf) {
	if (buf.byteLength < 24) return null;
	const dv = new DataView(buf), o = buf.byteLength - 16;
	if (dv.getUint32(o, true) !== TRAILER_MAGIC || dv.getUint32(o + 12, true) !== (~TRAILER_MAGIC >>> 0)) return null;
	const crc = crc32(new Uint8Array(buf, 0, o));
	return dv.getUint32(o + 4, true) === o && parseInt(crc, 16) === dv.getUint32(o + 8, true) ? crc : 'bad';
}

// Firmwarestand als Text: "Wallfree 0.1 (Build d2863d9)"; Kennung "<Version>+<Build>" aus dem Abbild,
// aeltere Abbilder tragen nur den Commit
function fwName(tag) {
	const i = tag.indexOf('+');
	return i < 0 ? 'Wallfree (Build ' + tag + ')' : 'Wallfree ' + tag.slice(0, i) + ' (Build ' + tag.slice(i + 1) + ')';
}

// Text hinter einer Kennung im Abbild (bis zum Nullbyte) oder null
function findTag(b, tag) {
	const t = new TextEncoder().encode(tag);
	outer: for (let i = 0; i + t.length < b.length; i++) {
		for (let k = 0; k < t.length; k++) if (b[i + k] !== t[k]) continue outer;
		let j = i + t.length, v = '';
		while (j < b.length && b[j] && v.length < 40) v += String.fromCharCode(b[j++]);
		return v;
	}
	return null;
}

// Vorpruefung: was der Bootloader selbst nicht prueft. soc: Ausfuehrung der laufenden Steuerung
// (/system/info). @return {version, soc, crc} (fremd: alle null) oder Fehlertext
function checkImage(buf, soc) {
	if (buf.byteLength < 8) return 'Datei zu klein';
	if (buf.byteLength > IMAGE_MAX) return 'Datei zu groß (höchstens 320 KB)';
	const dv = new DataView(buf), sp = dv.getUint32(0, true), rv = dv.getUint32(4, true);
	if ((sp & 0x2FF00000) !== 0x20000000 || !(rv & 1) || rv < 0x08010000 || rv >= 0x08070000) {
		return 'Kein Firmware-Abbild für die Adresse 0x08010000';
	}
	const b = new Uint8Array(buf);
	const version = findTag(b, TAG), isoc = version !== null ? findTag(b, SOC_TAG) : null;
	// Ausfuehrung: ein Abbild fuer den anderen Prozessor startet nicht oder falsch; Abbilder
	// ohne Kennung gab es nur fuer den STM32F207
	if (version !== null && soc && (isoc || 'stm32f207') !== soc) {
		return isoc ? 'Abbild für ' + socName(isoc) + ', diese Steuerung hat einen ' + socName(soc) + '. Nicht verwendbar.'
			: 'Älteres Wallfree-Abbild ohne Angabe des Prozessors (nur für STM32F207), diese Steuerung hat einen ' +
				socName(soc) + '. Nicht verwendbar.';
	}
	const crc = trailer(buf);
	if (crc === 'bad') return 'Datei beschädigt oder unvollständig (Prüfsumme falsch)';
	if (version !== null && crc === null) return 'Wallfree-Abbild ohne Prüfsumme (zu alt), nicht verwendbar';
	return { version, soc: isoc, crc };
}

// Wer antwortet unter der eigenen Adresse? 'wallfree', 'bootloader' oder 'weg'
async function probe() {
	try {
		const r = await fetch('/system/info', { cache: 'no-store', signal: AbortSignal.timeout(2000) });
		const t = await r.text();
		return t.trim().startsWith('{') ? 'wallfree' : r.ok ? 'bootloader' : 'weg';
	} catch (e) { return 'weg'; }
}

// Erster Zustand aus der Liste, der sich meldet, oder null
async function waitForAny(list, seconds) {
	for (let i = 0; i < seconds; i++) {
		const st = await probe();
		if (list.includes(st)) return st;
		await new Promise((r) => setTimeout(r, 1000));
	}
	return null;
}

// Upload an den Bootloader. Angekommen: 200 und eine Seite ohne Upload-Formular; ein Abbruch
// schliesst die Verbindung ohne Antwort, ohne Datei kommt das Formular zurueck.
async function uploadImage(file) {
	const fd = new FormData();
	fd.append('datafile', new Blob([file.buf], { type: 'application/octet-stream' }),
		file.name || 'firmware.bin');
	const ctl = new AbortController();
	const timer = setTimeout(() => ctl.abort(), 30000);
	try {
		const r = await fetch('/upload.cgi', { method: 'POST', body: fd, signal: ctl.signal });
		// Der Bootloader sendet HTTP/1.0 ohne Laenge und startet danach die Firmware, ohne die
		// Verbindung zu schliessen: nur lesen, bis die Seite da ist oder 3 s nichts mehr kommt
		const rd = r.body.getReader();
		const dec = new TextDecoder();
		let t = '';
		for (;;) {
			const res = await Promise.race([rd.read(),
				new Promise((ok) => setTimeout(() => ok(null), 3000))]);
			if (!res || res.done) break;
			t += dec.decode(res.value, { stream: true });
			if (/<\/html>/i.test(t)) break;
		}
		return r.ok && t.trim() !== '' && !/upload\.cgi/i.test(t);
	} catch (e) {
		return false;
	} finally {
		clearTimeout(timer);
		ctl.abort();
	}
}

async function waitFor(what, seconds) {
	for (let i = 0; i < seconds; i++) {
		if (await probe() === what) return true;
		await new Promise((r) => setTimeout(r, 1000));
	}
	return false;
}

// Interne Schritte 0..5 (Uebergabe, Warten auf den Bootloader, Hochladen, Neustart, Ergebnis,
// fertig); angezeigt werden nur drei Stufen (Nutzer 2026-10-26)
const STAGES = [['Vorbereiten', 2], ['Übertragen', 3], ['Neustart', 5]];
const mmss = (s) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');

const PENDING = 'wallfree-update-crc';

function Update({ onBusy }) {
	const [file, setFile] = useState(null); // {name, buf, check}
	const [step, setStep] = useState(-1);
	const [tries, setTry] = useState(1); // Upload-Versuch 1..3
	const [msg, setMsg] = useState(null);
	// SOLL-BOOT-35: erst die Pruefsumme der laufenden Firmware belegt das ganze Abbild
	const showResult = async (crc, reload) => {
		const si = await api('/system/info');
		sessionStorage.removeItem(PENDING);
		const ok = si.update_result && si.update_result.ok && si.image && si.image.ok &&
			si.image.crc === crc;
		setStep(5);
		setMsg({ ok, reload: ok && reload, text: ok ? 'Update erfolgreich, ' + fwName(si.firmware + '+' + si.build) + (reload ? '. Seite lädt neu …' : '.')
			: si.image && !si.image.ok ? 'Update unvollständig angekommen: Die Firmware ist ' +
				'beschädigt, Laden ist gesperrt. Bitte das Update wiederholen.'
			: 'Update fehlgeschlagen, es läuft ' + fwName(si.firmware + '+' + si.build) + '.' });
		if (ok && reload) setTimeout(() => location.reload(), 3000);
	};
	// Ergebnis eines Updates, dessen Neustart die Anmeldung beendet hatte
	useEffect(() => {
		const crc = sessionStorage.getItem(PENDING);
		if (crc) showResult(crc, false).catch(() => {});
	}, []);
	const busy = step >= 0 && step < 5;
	const [t0, setT0] = useState(0);
	const [now, setNow] = useState(0);
	useEffect(() => {
		if (!busy) return undefined;
		const t = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(t);
	}, [busy]);
	// nach Erfolg bis zum Neuladen: die Live-Verbindung steht dann noch nicht wieder
	const hold = busy || (step === 5 && msg && msg.reload);
	// Kopfzeile und Ausgrauen (Main); Schliessen des Tabs braeche den Upload ab
	useEffect(() => { onBusy(hold); }, [hold]);
	useEffect(() => {
		const warn = (ev) => { ev.preventDefault(); ev.returnValue = ''; };
		if (busy) addEventListener('beforeunload', warn);
		return () => removeEventListener('beforeunload', warn);
	}, [busy]);
	useEffect(() => () => onBusy(false), []);
	const pick = async (ev) => {
		const f = ev.target.files[0];
		setMsg(null);
		if (!f) { setFile(null); return; }
		const buf = await f.arrayBuffer();
		let soc = null;
		try { soc = (await api('/system/info')).soc || null; } catch (e) { /* ohne Angabe: nur die uebrigen Pruefungen */ }
		setFile({ name: f.name, buf, check: checkImage(buf, soc) });
	};
	const run = async () => {
		const c = file.check, ver = c.version;
		const foreign = 'Kein Wallfree-Abbild (z. B. Originalfirmware). Danach ist diese ' +
			'Weboberfläche nicht mehr erreichbar. Wirklich aufspielen?';
		const others = '\n\nVorher evcc und andere Programme anhalten, die die Wallbox abfragen, und ' +
			'weitere Browser-Tabs schließen: Jede Anfrage während des Hochladens bricht das Update ab.';
		if (!await ask((ver ? fwName(ver) + ' aufspielen? Ein laufender Ladevorgang wird beendet.'
			: foreign) + others, 'Aufspielen')) return;
		setMsg(null);
		setT0(Date.now());
		setNow(Date.now());
		try {
			setStep(0);
			const r = await post('/system/update', {});
			quiet = true;
			setStep(1);
			if (!await waitFor('bootloader', 60)) {
				throw new Error('Der Bootloader antwortet nicht. Er wartet unter http://' + r.address +
					'/ bis zu 2 min auf einen Upload (von Hand möglich).');
			}
			setStep(2);
			// Bis zu 3 Uploads: Eine fremde Anfrage bricht einen Upload ab (Verbindung ohne
			// Antwort); nach der Uebergabe wartet der Bootloader dann noch unter derselben
			// Adresse (3 Versuche), danach ohne Programm unter 192.168.0.8. Das Ergebnis meldet
			// Wallfree nach dem Neustart (SOLL-BOOT-33).
			for (let n = 1; ; n++) {
				setTry(n);
				if (await uploadImage(file)) break;
				if (n >= 3) {
					throw new Error('Das Hochladen wurde dreimal abgebrochen (andere Anfrage an die ' +
						'Wallbox?). Der Bootloader wartet zunächst noch unter http://' + r.address +
						'/ auf die Datei, nach einigen Minuten unter http://192.168.0.8/.');
				}
				const st = await waitForAny(['bootloader', 'wallfree'], 90);
				if (st === 'wallfree') break; // verfruehtes Ende: Ergebnis pruefen
				if (!st) throw new Error('Der Bootloader antwortet nicht mehr.');
			}
			setStep(3);
			if (!ver) {
				setStep(5);
				setMsg({ ok: true, text: 'Übertragen. Die Steuerung startet die aufgespielte Firmware.' });
				return;
			}
			if (!await waitFor('wallfree', 180)) throw new Error('Wallfree meldet sich nicht zurück.');
			quiet = false;
			setStep(4);
			// Der Neustart beendet die Sitzung (F46): Nach der erneuten Anmeldung prueft die
			// wieder geladene Karte das Ergebnis (pendingCheck)
			sessionStorage.setItem(PENDING, c.crc);
			await showResult(c.crc, true);
		} catch (e) {
			quiet = false;
			setStep(-1);
			setMsg({ ok: false, text: e.message });
		}
	};
	const c = file && file.check;
	return html`<${Card} title="Firmware-Update">
		<div class="row"><input type="file" accept=".bin" disabled=${busy} onChange=${pick} /></div>
		${c && html`<p class=${typeof c === 'string' ? 'bad msg' : c.version ? 'msg' : 'warn msg'}>
			${typeof c === 'string' ? c : c.version ? fwName(c.version) + ', ' + (c.soc ? socName(c.soc) + ', ' : '') +
			Math.round(file.buf.byteLength / 1024) + ' KB, Prüfsumme ' + c.crc : 'Kein Wallfree-Abbild (z. B. Originalfirmware)'}</p>`}
		${busy && html`<div class="progress">
			<p><strong>Update läuft – bitte warten.</strong> Das dauert meist weniger als eine Minute
				<span class="muted"> (seit ${mmss(Math.max(0, Math.round((now - t0) / 1000)))})</span>.</p>
			<div class="stages">${STAGES.map(([s, end], i) => {
				const from = i ? STAGES[i - 1][1] : 0;
				const st = step >= end ? 'ok' : step >= from ? '' : 'muted';
				const again = i === 1 && tries > 1 ? ` (Versuch ${tries} von 3)` : '';
				return html`<span class=${st}>${step >= end ? '✓ ' : ''}${s}${again}${st === '' ? ' …' : ''}</span>`;
			})}</div>
			<p class="muted msg">Die Steuerung ist währenddessen nicht erreichbar. Diese Seite bitte offen lassen.</p>
		</div>`}
		<div class="row actions"><button class="primary" disabled=${!c || typeof c === 'string' || busy}
			onClick=${run}>Update starten</button></div>
		<${Msg} m=${msg} />
		<p class="muted msg">Die Datei geht an den Bootloader der Steuerung; ohne Upload startet er nach
			2 min wieder die bisherige Firmware. Die Einstellungen bleiben erhalten. Während des Updates
			darf nichts anderes die Wallbox abfragen (evcc anhalten, andere Tabs schließen).</p>
	<//>`;
}

// Expertenansicht (Nutzer 2026-10-27): nur Anzeige, je Browser gespeichert, ab Werk aus;
// ohne localStorage (privates Fenster) gilt die einfache Ansicht
const EXPERT_KEY = 'wallfree.expert';
function loadExpert() {
	try { return localStorage.getItem(EXPERT_KEY) === '1'; } catch (e) { return false; }
}
function saveExpert(on) {
	try { localStorage.setItem(EXPERT_KEY, on ? '1' : '0'); } catch (e) { /* nur fuer diese Sitzung */ }
}

function ViewCard({ expert, setExpert }) {
	return html`<${Card} title="Ansicht">
		<label class="check"><input type="checkbox" checked=${expert} onChange=${(e) => setExpert(e.target.checked)} />
			Expertenansicht</label>
		<p class="muted msg">Zeigt zusätzlich die Parameter der Ladelogik (Einstellungen → Laden) und die
			Rohwerte unter Status (Ladestrom, Zähler, Ladelogik, CP-Oszilloskop). Gilt nur für diesen Browser.</p>
	<//>`;
}

function SystemPage({ onBusy, expert, setExpert }) {
	const [si, setSi] = useState(null);
	const [msg, setMsg] = useState(null);
	useEvery(() => api('/system/info').then(setSi).catch(() => {}), 10000);
	return html`<${Card} title="System">
		${si && html`<table>
			<tr><td>Firmware</td><td class="num">Wallfree ${si.firmware}<br />
				<small class="muted">Build ${si.build}${si.soc ? ', ' + socName(si.soc) : ''}</small></td></tr>
			<tr><td>Laufzeit</td><td class="num">${dur(si.uptime_ms)}</td></tr>
			<tr><td>Letzter Reset</td><td class="num wrap">${resetText(si.reset_reason, si.reset_detail)}</td></tr>
			${si.mac && html`<tr><td>MAC-Adresse</td><td class="num">${si.mac}</td></tr>`}
			${si.image && html`<tr><td>Prüfsumme</td><td class="num ${si.image.ok ? '' : 'bad'}">
				${si.image.crc}${si.image.ok ? '' : ' – beschädigt, Laden gesperrt'}</td></tr>`}
			${si.update_result && html`<tr><td>Letztes Update</td><td class="num ${si.update_result.ok ? 'ok' : 'bad'}">
				${si.update_result.ok ? 'erfolgreich' : 'fehlgeschlagen'}</td></tr>`}
		</table>`}
		<div class="row actions"><button onClick=${() => restart(setMsg)}>Neu starten</button>
			<button onClick=${logout}>Abmelden</button></div>
		<${Msg} m=${msg} />
	<//>
	<${Card} title="Einrichtungsassistent">
		<p class="msg">Führt durch Modbus, die Übernahme der bisherigen Einstellungen, Schalter und Frontanzeige.</p>
		<div class="row actions"><button onClick=${() => { location.hash = '#/einrichtung'; }}>Assistent starten</button></div>
	<//>
	<${ViewCard} expert=${expert} setExpert=${setExpert} />
	${expert && html`<${SysConfig} part="temperatur" />`}
	${expert && html`<${Console} />`}
	<${Update} onBusy=${onBusy} />
	<${Card} title="Lizenz">
		<p class="msg">Wallfree ist freie Software unter der Apache License 2.0 und wird ohne jede
			Gewährleistung bereitgestellt. Sie enthält Zephyr, Preact, htm und weitere Software anderer
			Autoren: <a href="/lizenzen.txt" target="_blank">Lizenzhinweise</a>.</p>
	<//>`;
}

// Vervollstaendigung (SOLL-SH-23): Kommandobaum einmal von der Steuerung, Namen der Parameter
// bei Bedarf aus den Parameterbeschreibungen. Liefert die Vorschlaege fuer das letzte Wort.
const ARG_NAMES = { 'param get': 'p', 'param set': 'p', 'param list': 'p', 'sys set': 's' };
function useCompletion() {
	const tree = useRef(null);
	const names = useRef({});
	const [, setReady] = useState(0);
	useEffect(() => {
		api('/system/shell_commands').then((t) => { tree.current = t; setReady((n) => n + 1); }).catch(() => {});
	}, []);
	const loadNames = (k) => {
		if (names.current[k]) return;
		names.current[k] = [];
		api(k === 'p' ? '/evse/param_info' : '/system/config_info')
			.then((l) => { names.current[k] = l.map((x) => [x.name, x.help]); setReady((n) => n + 1); })
			.catch(() => { delete names.current[k]; });
	};
	// Vorschlaege [Wort, Hilfe] fuer die Zeile; ctx = alles vor dem letzten Wort
	return (line) => {
		const words = line.replace(/^\s+/, '').split(/\s+/);
		const last = words.pop(), ctx = words.join(' ');
		let opts = [];
		if (ARG_NAMES[ctx]) {
			loadNames(ARG_NAMES[ctx]);
			opts = names.current[ARG_NAMES[ctx]];
		} else if (tree.current) {
			const pre = ctx ? ctx + ' ' : '';
			opts = tree.current.filter(([p]) => p.startsWith(pre) && p.length > pre.length
				&& !p.slice(pre.length).includes(' ')).map(([p, h]) => [p.slice(pre.length), h]);
		}
		return { ctx, last, opts: opts.filter(([w]) => w.startsWith(last)) };
	};
}

const commonPrefix = (l) => l.reduce((a, w) => { let i = 0; while (i < a.length && a[i] === w[i]) i++; return a.slice(0, i); });

// Ein Kommando je Anfrage; Verlauf mit Pfeil hoch/runter nur in dieser Seite; Tab ergaenzt,
// Vorschlaege darunter zum Antippen (Handy ohne Tab-Taste)
function Console() {
	const [lines, setLines] = useState([]);
	const [cmd, setCmd] = useState('');
	const [busy, setBusy] = useState(false);
	const hist = useRef({ list: [], pos: 0 });
	const out = useRef(null);
	const input = useRef(null);
	const complete = useCompletion();
	useEffect(() => {
		if (out.current) out.current.scrollTop = out.current.scrollHeight;
		if (input.current && lines.length) input.current.focus();
	}, [lines]);
	const run = async (ev) => {
		ev.preventDefault();
		const c = cmd.trim();
		if (!c || busy) return;
		const h = hist.current;
		if (h.list[h.list.length - 1] !== c) h.list = [...h.list, c].slice(-50);
		h.pos = h.list.length;
		setCmd('');
		setBusy(true);
		let text, bad = false;
		try { text = await shell(c); } catch (e) { text = e.message; bad = true; }
		setLines((l) => [...l.slice(-19), { cmd: c, text: text.replace(/\s+$/, ''), bad }]);
		setBusy(false);
	};
	const sugg = cmd.trim() ? complete(cmd) : { opts: [] };
	const take = (w, done) => {
		setCmd((sugg.ctx ? sugg.ctx + ' ' : '') + w + (done ? ' ' : ''));
		if (input.current) input.current.focus();
	};
	const key = (ev) => {
		const h = hist.current;
		if (ev.key === 'Tab') {
			if (!cmd.trim()) return;
			ev.preventDefault();
			const o = sugg.opts.map(([w]) => w);
			if (o.length === 1) take(o[0], true);
			else if (o.length > 1) take(commonPrefix(o), false);
			return;
		}
		if (ev.key === 'ArrowUp' && h.pos > 0) h.pos--;
		else if (ev.key === 'ArrowDown' && h.pos < h.list.length) h.pos++;
		else return;
		ev.preventDefault();
		setCmd(h.list[h.pos] || '');
	};
	// Vorschlaege nur, solange es etwas zu waehlen gibt (nicht beim fertig getippten Wort)
	const show = sugg.opts.length > 0 && !(sugg.opts.length === 1 && sugg.opts[0][0] === sugg.last);
	return html`<${Card} title="Konsole">
		<p class="muted msg">Shell-Kommandos für die Diagnose, z. B. <code>status</code>, <code>log</code> (jüngste
			Meldungen), <code>param list lock</code> oder <code>threads</code>; <code>help</code> zeigt
			alle. Tab ergänzt Kommandos und Parameternamen. Kommandos wirken sofort und ohne Rückfrage.</p>
		${lines.length > 0 && html`<pre class="console" ref=${out}>${lines.map((l) =>
			html`<b>› ${l.cmd}</b>${'\n'}<span class=${l.bad ? 'bad' : ''}>${l.text}</span>${'\n'}`)}</pre>`}
		<form class="row cmdline" onSubmit=${run}>
			<input class="mono" ref=${input} value=${cmd} onInput=${(e) => setCmd(e.target.value)} onKeyDown=${key}
				maxlength="255" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="status"
				aria-label="Kommando" />
			<button type="submit" disabled=${busy}>${busy ? 'Läuft …' : 'Ausführen'}</button>
		</form>
		${show && html`<div class="sugg">${sugg.opts.slice(0, 60).map(([w, help]) =>
			html`<button type="button" class="mono" title=${help} onMouseDown=${(e) => e.preventDefault()}
				onClick=${() => take(w, true)}>${w}</button>`)}</div>`}
	<//>`;
}

function Credentials({ first }) {
	const [u, setU] = useState('');
	useEffect(() => { api('/credentials').then((c) => setU(c.user || '')).catch(() => {}); }, []);
	const [p1, setP1] = useState('');
	const [p2, setP2] = useState('');
	const [msg, setMsg] = useState(null);
	const save = async (ev) => {
		ev.preventDefault();
		if (p1 !== p2) { setMsg({ ok: false, text: 'Passwörter verschieden' }); return; }
		try {
			await post('/credentials', { user: u, password: p1 });
			// alle Sitzungen enden (F46): mit den neuen Zugangsdaten gleich wieder anmelden
			const r = await login(u, p1);
			setMsg({ ok: true, text: r.ok ? 'Gespeichert.' : 'Gespeichert. Bitte mit den neuen Zugangsdaten anmelden.' });
			setTimeout(() => location.reload(), 1500);
		} catch (e) { setMsg({ ok: false, text: e.message }); }
	};
	return html`<${Card} title=${first ? 'Zugangsdaten festlegen' : 'Zugangsdaten ändern'}>
		${first && html`<p>Die Steuerung nutzt noch den Werkszugang. Bitte Benutzer und neues Passwort
			festlegen; erst danach sind Oberfläche und API (auch für evcc) nutzbar.</p>`}
		<form onSubmit=${save}>
			<label>Benutzer<input value=${u} onInput=${(e) => setU(e.target.value)} autocomplete="username" /></label>
			<label>Neues Passwort (8–64 Zeichen)<input type="password" value=${p1}
				onInput=${(e) => setP1(e.target.value)} autocomplete="new-password" /></label>
			<label>Wiederholen<input type="password" value=${p2}
				onInput=${(e) => setP2(e.target.value)} autocomplete="new-password" /></label>
			<button class="primary" type="submit">Speichern</button>
		</form>
		<${Msg} m=${msg} />
		<p class="muted msg">Die Verbindung ist nicht verschlüsselt (kein HTTPS): Wer im Heimnetz mitlauscht,
			kann alle angezeigten Daten lesen. Bei der Anmeldung schickt der Browser das Passwort nicht
			mit, sondern nur einen daraus berechneten Prüfwert. Beim Ändern hier wird das neue Passwort
			dagegen lesbar übertragen.</p>
	<//>`;
}

// ------------------------------------------------------------ Verlauf (SOLL-API-33)

const HF_CONN = 1, HF_CHG = 2, HF_ERR = 4;
const HL = 36, HR = 8, HH = 90, HGAP = 34, HBAND = 10;
const hm = (t) => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const flagText = (f) => (f & HF_ERR ? 'Fehler' : f & HF_CHG ? 'lädt' : f & HF_CONN ? 'angesteckt' : 'kein Fahrzeug');

function useHistory() {
	const [h, setH] = useState(null);
	useEvery(() => timed('/evse/history').then(([j, at]) => setH({ ...j, at })).catch(() => {}), 60000);
	return h;
}

// Zeilen mit Beginn/Ende in Browserzeit (age_ms gilt zum Abrufzeitpunkt); das laufende
// Intervall endet jetzt
function histRows(h) {
	const now = Date.now(), n = h.rows.length, end0 = h.at - h.age_ms;
	const rows = h.rows.map((r, i) => {
		const t1 = end0 - (n - 1 - i) * h.interval_ms;
		return { t0: t1 - h.interval_ms, t1, p: r[0], a: r[1], f: r[2] };
	});
	if (h.current) rows.push({ t0: end0, t1: now, p: h.current[0], a: h.current[1], f: h.current[2], cur: true });
	return rows;
}

// Stufen je Intervall; null = Luecke. @return [Linie, Flaeche bis base]
function steps(rows, X, Y, val, base) {
	let line = '', area = '', run = [];
	const flush = () => {
		if (!run.length) return;
		const pts = run.map(([x, y]) => x.toFixed(1) + ' ' + y.toFixed(1)).join('L');
		line += 'M' + pts;
		area += 'M' + run[0][0].toFixed(1) + ' ' + base + 'L' + pts + 'L' + run[run.length - 1][0].toFixed(1) + ' ' + base + 'Z';
		run = [];
	};
	for (const r of rows) {
		const v = val(r);
		if (v === null) { flush(); continue; }
		run.push([X(r.t0), Y(v)], [X(r.t1), Y(v)]);
	}
	flush();
	return [line, area];
}

// Zustandsband: gleiche Nachbarn zu einem Block zusammengefasst
const bandCls = (f) => (f & HF_ERR ? 'err' : f & HF_CHG ? 'chg' : f & HF_CONN ? 'conn' : null);
function band(rows) {
	const out = [];
	for (const r of rows) {
		const c = bandCls(r.f), last = out[out.length - 1];
		if (last && last[0] === c && last[2] === r.t0) last[2] = r.t1;
		else out.push([c, r.t0, r.t1]);
	}
	return out.filter((b) => b[0]);
}

// in der tatsaechlichen Breite gezeichnet, damit die Schrift auf dem Handy nicht schrumpft
function History({ h, maxA }) {
	const [hover, setHover] = useState(null);
	const [HW, setW] = useState(640);
	const ref = useRef(null);
	useEffect(() => {
		const o = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
		o.observe(ref.current);
		return () => o.disconnect();
	}, []);
	const rows = h ? histRows(h) : [];
	return html`<${Card} title="Verlauf"><div ref=${ref}>${!h ? html`<p class="muted">Lade …</p>`
		: !rows.length ? html`<p class="muted">Noch keine Werte seit dem Start.</p>`
		: chart(h, rows, maxA, HW, hover, setHover)}</div><//>`;
}

function chart(h, rows, maxA, HW, hover, setHover) {
	const now = Date.now();
	const x0 = Math.min(rows[0].t0, now - 6 * 3600e3), span = now - x0;
	const X = (t) => HL + (t - x0) / span * (HW - HL - HR);
	const panels = [];
	if (rows.some((r) => r.p !== null)) {
		const max = Math.max(1, Math.ceil(Math.max(...rows.map((r) => r.p || 0)) / 1000));
		panels.push(['Leistung (kW)', max, (r) => (r.p === null ? null : r.p / 1000), true]);
	}
	panels.push(['Erlaubter Strom (A)', Math.max(maxA || 32, ...rows.map((r) => Math.ceil(r.a / 1000))),
		(r) => r.a / 1000, false]);
	const bandY = panels.length * (HH + HGAP);
	const height = bandY + HBAND + 22;
	const stepH = span > 24 * 3600e3 ? 6 : span > 8 * 3600e3 ? 3 : 1;
	const ticks = [];
	for (let t = Math.ceil(x0 / 3600e3) * 3600e3; t < now; t += 3600e3) {
		if (new Date(t).getHours() % stepH === 0) ticks.push(t);
	}
	const r = hover === null ? null : rows[hover];
	const xm = r && X((r.t0 + r.t1) / 2);
	const move = (e) => {
		const b = e.currentTarget.ownerSVGElement.getBoundingClientRect();
		const t = x0 + ((e.clientX - b.left) / b.width * HW - HL) / (HW - HL - HR) * span;
		// naechstgelegenes Intervall: auch schmale (laufendes kurz nach dem Start) treffbar
		const dist = (x) => (t < x.t0 ? x.t0 - t : t > x.t1 ? t - x.t1 : 0);
		setHover(rows.reduce((b, x, i) => (dist(x) < dist(rows[b]) ? i : b), 0));
	};
	// Werte nur beim Zeigen/Tippen, an der Kurve
	return html`<div class="h-wrap">
		${r && html`<div class="h-tip" style=${'left:' + Math.min(Math.max(xm, 90), HW - 90) + 'px'}>
			${hm(r.t0)}–${r.cur ? 'jetzt' : hm(r.t1)}<br />
			${r.p !== null ? html`<b>${num(r.p / 1000, 1)} kW</b> · ` : ''}erlaubt <b>${amps(r.a)}</b> · ${flagText(r.f)}</div>`}
		<svg class="hist" viewBox=${'0 0 ' + HW + ' ' + height} role="img" aria-label="Verlauf der letzten Stunden">
			${panels.map(([title, max, val, fill], k) => {
				const y0 = k * (HH + HGAP) + 18, Y = (v) => y0 + HH - v / max * HH;
				const [line, area] = steps(rows, X, Y, val, y0 + HH);
				return html`<g>
					<text class="h-title" x=${HL} y=${y0 - 8}>${title}</text>
					${[0, max / 2, max].map((g) => html`<line class="h-grid" x1=${HL} x2=${HW - HR} y1=${Y(g)} y2=${Y(g)} />
						<text class="h-ax" x=${HL - 6} y=${Y(g) + 4}>${num(g, g % 1 ? 1 : 0)}</text>`)}
					${fill && html`<path class="h-area" d=${area} />`}
					<path class="h-line" d=${line} />
				</g>`;
			})}
			${band(rows).map(([c, t0, t1]) => html`<rect class=${'h-band ' + c} x=${X(t0)} y=${bandY}
				width=${Math.max(2, X(t1) - X(t0) - 2)} height=${HBAND} rx="2" />`)}
			${ticks.map((t) => html`<text class="h-ax mid" x=${X(t)} y=${bandY + HBAND + 16}>${hm(t)}</text>`)}
			${r && html`<line class="h-cross" x1=${xm} x2=${xm} y1="10" y2=${bandY + HBAND} />`}
			<rect class="h-hit" x=${HL} y="0" width=${HW - HL - HR} height=${bandY + HBAND}
				onPointerMove=${move} onPointerDown=${move} onPointerLeave=${() => setHover(null)} />
		</svg></div>
		<p class="legend"><i class="sw chg"></i>lädt <i class="sw conn"></i>angesteckt <i class="sw err"></i>Fehler</p>
		<p class="muted msg">Mittelwerte je ${h.interval_ms / 60000} min seit dem Start der Steuerung (höchstens 48 h);
			nach einem Neustart leer.</p>`;
}

// ------------------------------------------------------------ Bereiche

// CP-Oszilloskop (SOLL-API-34): aequivalente Abtastung der zweiten Periodenhaelfte; die zentrierte
// PWM ist symmetrisch, die erste Haelfte ist das Spiegelbild. Spannung je Punkt: CP+-Kanal,
// solange er ueber 1,5 V liegt, sonst minus CP--Kanal. Schwellen nach IEC 61851 (A..D, -12 V).
function CpScope() {
	const [d, setD] = useState(null);
	const [busy, setBusy] = useState(false);
	const [err, setErr] = useState(null);
	const take = async () => {
		setBusy(true);
		try { setD(await api('/evse/cp_scope')); setErr(null); } catch (e) { setErr(e.message); }
		setBusy(false);
	};
	const W = 600, H = 230, X0 = 40, Y = (mv) => 12 + (13000 - mv) * (H - 36) / 26000;
	const X = (us) => X0 + (us + 500) * (W - X0 - 8) / 1000;
	let path = '';
	if (d) {
		const pts = d.pos_mv.map((p, i) => [d.t0_us + i * d.dt_us - 1000, p > 1500 ? p : -d.neg_mv[i]]);
		const all = pts.concat(pts.map(([t, v]) => [-t, v])).sort((a, b) => a[0] - b[0]);
		path = all.map(([t, v], i) => (i ? 'L' : 'M') + X(t).toFixed(1) + ' ' + Y(v).toFixed(1)).join(' ');
	}
	const lines = [[12000, 'A 12 V'], [9000, 'B 9 V'], [6000, 'C 6 V'], [3000, 'D 3 V'], [0, '0 V'], [-12000, '−12 V']];
	return html`<${Card} title="CP-Oszilloskop">
		<div class="row"><button onClick=${take} disabled=${busy}>${busy ? 'Aufnahme …' : 'Aufnehmen'}</button>
			${d && html`<span class="muted">Tastgrad ${(d.duty / 10).toFixed(1)} %</span>`}</div>
		${err && html`<p class="bad msg">${err}</p>`}
		${d && html`<svg class="scope" viewBox=${'0 0 ' + W + ' ' + H} role="img" aria-label="CP-Signal über eine Periode (Oszilloskop)">
			${lines.map(([mv, t]) => html`<line class="h-grid" x1=${X0} x2=${W - 8} y1=${Y(mv)} y2=${Y(mv)} />
				<text class="h-ax" x=${X0 - 4} y=${Y(mv) + 4}>${t}</text>`)}
			${[-500, -250, 0, 250, 500].map((us) => html`<text class=${us === 500 ? 'h-ax' : 'h-ax mid'} x=${X(us)} y=${H - 4}>${us} µs</text>`)}
			<path class="scope-line" d=${path} />
		</svg>
		<p class="muted msg">Eine PWM-Periode (1 ms), Mitte = positiver Puls. Gemessen über etwa 110 Perioden mit
			verschobenem Abtastzeitpunkt; die Messung der Ladelogik läuft dabei unverändert weiter.</p>`}
	<//>`;
}

// Zustand der Verbindungen (die Werte dazu unter Einstellungen); nacheinander abgefragt, damit die
// Seite nur einen der wenigen Verbindungsplaetze der Steuerung braucht
function Connections({ meter }) {
	const [d, setD] = useState(null);
	const stop = useRef(false);
	useEffect(() => () => { stop.current = true; }, []);
	useEvery(async () => {
		try {
			const cfg = await api('/system/config');
			const si = await api('/system/info');
			const mq = await api('/mqtt/state');
			if (!stop.current) setD({ a: cfg.active, si, mq });
		} catch (e) { /* naechster Versuch */ }
	}, 10000);
	if (!d) return html`<${Card} title="Verbindungen"><p class="muted">…</p><//>`;
	const { a, si, mq } = d;
	const st = meter && meter.state;
	return html`<${Card} title="Verbindungen"><table>
		<tr><td>Netzwerk</td><td class="num wrap">${a.net_dhcp ? 'Adresse per DHCP' : 'feste Adresse ' + a.net_ip}<br />
			<small class="muted">Hostname ${a.net_hostname || 'automatisch'}</small></td></tr>
		<tr><td>Uhrzeit</td><td class="num wrap">${si.time ? html`${new Date(si.time.time_ms).toLocaleString('de-DE')}<br />
			<small class="muted">${si.time.server ? `${si.time.server}, abgeglichen vor ${dur(si.time.synced_ms)}` : 'aus der internen Uhr, noch nicht abgeglichen'}</small>`
			: a.ntp_enable ? 'unbekannt (Zeitserver antwortet nicht)' : 'unbekannt (Zeitserver aus)'}</td></tr>
		<tr><td>MQTT</td><td class="num wrap">${MQTT_STATES[mq.connection_state]}${mq.connection_state ? html`<br />
			<small class="muted">${a.mqtt_broker}:${a.mqtt_port}, Präfix ${mq.prefix}, gesendet ${mq.published},
			Befehle ${mq.commands}${mq.rejected ? ' (abgelehnt ' + mq.rejected + ': ' + mq.last_reject + ')' : ''}</small>` : ''}</td></tr>
		<tr><td>Zähler</td><td class="num wrap">${st ? METER_STATUS[st.status] || st.status : METER_STATUS.off}</td></tr>
		${si.mcu_temp_dc != null && html`<tr><td>Prozessortemperatur</td><td class="num wrap">${Math.round(si.mcu_temp_dc / 10)} °C<br />
			<small class="muted">${a.mcu_temp_offset ? 'abgeglichen um ' + (a.mcu_temp_offset / 10).toLocaleString('de-DE') + ' °C'
				: 'kann um einige Grad abweichen'}</small></td></tr>`}
	</table><//>`;
}

// Einfache Ansicht: Verlauf, Verbindungen, Fehler, Ereignisprotokoll; Expertenansicht zusaetzlich Rohwerte
function Status({ live, expert }) {
	const h = useHistory();
	return html`<${History} h=${h} maxA=${live.limits && live.limits.hardware / 1000} />
		<${Connections} meter=${live.meter} /><${Errors} /><${EventLog} live=${live} all=${true} />
		${expert && html`<${CurrentTable} l=${live.limits} meter=${live.meter} /><${CpScope} />
			<${Meter} m=${live.meter} /><${Params} kinds=${['status']} />`}`;
}

// "Laden" (Parameter der Ladelogik) nur in der Expertenansicht
const SETTINGS = [['laden', 'Laden'], ['netzwerk', 'Netzwerk'], ['mqtt', 'MQTT'], ['modbus', 'Modbus'],
	['zaehler', 'Zähler'],
	['zugang', 'Anmeldedaten']];

function Settings({ sub, live, expert }) {
	const tabs = SETTINGS.filter(([k]) => expert || k !== 'laden');
	const s = tabs.some(([k]) => k === sub) ? sub : tabs[0][0];
	return html`<nav class="sub">${tabs.map(([k, t]) =>
		html`<a href=${'#/einstellungen/' + k} class=${s === k ? 'sel' : ''}>${t}</a>`)}</nav>
		${s === 'laden' ? html`<${Params} kinds=${['config', 'runtime']} />`
		: s === 'zugang' ? html`<${Credentials} first=${false} />`
		: html`<${SysConfig} key=${s} part=${s} />`}`;
}

// ------------------------------------------------------------ Einrichtungsassistent

// Alle Schritte schreiben die Parameter der Steuerung, auch "Gelesen und verstanden"
// (setup_read). Bis setup_done laedt sie nicht (SOLL-SETUP-01/02).

const WIZ_STEPS = ['Hinweise', 'Modbus', 'Bisherige Einstellungen', 'Schalter', 'Frontanzeige', 'Fertig'];

// Kurzfassung der DIP-Wirkung (docs/hardware.md Abschnitt 3)
const DIP_TEXT = ['Steckdose: Belastbarkeit des Ladekabels (PP) auswerten',
	'Kabel mit 13 A abweisen (mit D1)', 'Kabel mit 20 A zulassen (mit D1 und D2)',
	'Steckerverriegelung ansteuern', 'Schützfehler an einen weiteren Ausgang melden (hier ohne sichtbare Wirkung)',
	'Rückmeldung der Verriegelung auswerten (Eingang LD)', 'Laden nur mit Freigabe über EN, z. B. Schlüsselschalter',
	'Verfügbarkeit über Eingang XR', 'Manuelle Verriegelung über Eingang ML',
	'Freigabe über die Ladestrom-Vorgabe der Schnittstelle (evcc startet und beendet das Laden)'];
const DIP_TYPICAL = [
	['fest angeschlossenes Ladekabel, ohne Schlüsselschalter, mit evcc', [10]],
	['Steckdose mit Verriegelung und Rückmeldung, mit Schlüsselschalter', [1, 2, 3, 4, 6, 7]],
	['Steckdose mit Verriegelung und Rückmeldung, mit Schlüsselschalter und evcc: evcc startet und stoppt das Laden; Schlüssel an lädt mit dem Höchststrom, egal was evcc vorgibt', [1, 2, 3, 4, 6, 7, 10]],
];
const ROTARY_A = ['5-%-Modus (kein Laden)', '6 A', '10 A', '13 A', '16 A', '20 A', '32 A', '63 A', '70 A', '80 A'];

// Hinweise zu widersprüchlichen oder heiklen Stellungen; [Stufe, Text]
function switchHints(dip, rotary, ld) {
	const on = (n) => (dip >> (n - 1)) & 1;
	const h = [];
	if (rotary === 0 || rotary >= 10) h.push(['bad', 'Drehschalter auf ' + (rotary >= 10 ? 'ungültiger Stellung' : '0 (5-%-Modus)') + ': die Ladestation lädt nicht.']);
	if (on(2) && !on(1)) h.push(['warn', 'D2 wirkt nur zusammen mit D1.']);
	if (on(3) && !(on(1) && on(2))) h.push(['warn', 'D3 wirkt nur zusammen mit D1 und D2.']);
	if (on(6) && !on(4)) h.push(['warn', 'D6 (Rückmeldung) ohne D4 (Verriegelung) ist wirkungslos.']);
	if (on(4) && on(6) && ld === 3) h.push(['warn', 'Bei wallbe-Ladestationen meldet der Verriegelungsmotor nur einen kurzen Impuls. Eingang LD steht auf „Dauersignal“, damit schlägt das Verriegeln fehl.', 'ld']);
	if (on(4) && !on(1)) h.push(['warn', 'Verriegelung (D4) ohne Steckdose (D1): bei fest angeschlossenem Kabel meist nicht gewollt.']);
	if (on(7) && on(10)) h.push(['ok', 'D7 und D10: evcc startet und stoppt das Laden über den Ladestrom. Steht der Schlüssel auf an, lädt die Station mit dem Höchststrom, egal was evcc vorgibt.']);
	return h;
}

function SwitchPicture({ dip, rotary }) {
	const W = 64, top = 18, pitch = 22;
	const rot = rotary === undefined ? '?' : rotary.toString(16).toUpperCase();
	return html`<svg class="wiz-sw" viewBox="0 0 300 260" role="img" aria-label="Stellung von Drehschalter und DIP-Schaltern">
		<g transform="translate(60 120)">
			<circle r="44" class="sw-body" />
			<circle r="30" class="sw-knob" />
			<text y="9" class="sw-big">${rot}</text>
			<text y="70" class="sw-cap">Drehschalter</text>
			<text y="88" class="sw-sub">${rotary === undefined ? '' : rotary < 10 ? ROTARY_A[rotary] : 'ungültig'}</text>
		</g>
		<g transform="translate(150 ${top})">
			<rect x="0" y="-8" width=${W + 52} height=${10 * pitch + 6} rx="6" class="sw-body" />
			${[...Array(10).keys()].map((i) => {
				const on = dip !== undefined && (dip >> i) & 1;
				return html`<g transform=${'translate(0 ' + i * pitch + ')'}>
					<text x="12" y="13" class="sw-lbl">D${i + 1}</text>
					<rect x="38" y="1" width=${W} height="16" rx="3" class="sw-slot" />
					<rect x=${on ? 38 + W - 30 : 38} y="1" width="30" height="16" rx="3" class=${on ? 'sw-on' : 'sw-off'} />
				</g>`;
			})}
			<text x=${38 + W} y=${10 * pitch + 14} class="sw-sub" text-anchor="end">ON →</text>
		</g>
	</svg>`;
}

// Auswahl eines Parameters, speichert sofort
function WizSelect({ name, value, opts, onSaved, only }) {
	const [msg, setMsg] = useState(null);
	const save = async (v) => {
		try {
			await post('/evse/params', { [name]: Number(v) });
			setMsg({ ok: true, text: 'gespeichert' });
			onSaved();
		} catch (e) { setMsg({ ok: false, text: e.body && e.body.errors ? e.body.errors[name] : e.message }); }
	};
	const idx = only || opts.map((_, i) => i);
	return html`<div class="row"><select value=${value} onChange=${(e) => save(e.target.value)}>
		${value !== undefined && !idx.includes(value) && html`<option value=${value}>${value} – ${opts[value]}</option>`}
		${idx.map((i) => html`<option value=${i}>${i} – ${opts[i]}</option>`)}</select><${Msg} m=${msg} /></div>`;
}

// Leuchtring der wallbe Eco 2.0: rot ER, blau VR, gruen CR (wallbe2 hardware.md)
const FRONT = [['rot', 'ER', 0, '#e5484d'], ['blau', 'VR', 2, '#3b82f6'], ['grün', 'CR', 3, '#22c55e']];
const FRONT_WALLBE = { out_function_er: 15, out_function_vr: 16, out_function_cr: 40 };

// Einstellungen der Originalsteuerung (Sektor 3, SOLL-SETUP-03): alle Felder nach SOLL-NVM-10,
// einzeln waehlbar; geschrieben wird wie unter Einstellungen (POST /evse/params)
const ORIG_ROWS = [
	['out_function_er', 'Ausgang ER (Ring rot)'], ['out_function_lr', 'Ausgang LR'],
	['out_function_vr', 'Ausgang VR (Ring blau)'], ['out_function_cr', 'Ausgang CR (Ring grün)'],
	['in_function_ld', 'Eingang LD'], ['in_function_en', 'Eingang EN'], ['in_function_ml', 'Eingang ML'],
	['in_function_xr', 'Eingang XR'], ['in_function_in', 'Eingang IN'],
	['contactor_monitor', 'Schützüberwachung'],
	['lock_pulse', 'Impuls Verriegeln'], ['unlock_pulse', 'Impuls Entriegeln'],
	['lock_cycle_gap', 'Abstand der Verriegelungszyklen'],
	['reject_state_d', 'Status D (Belüftung) abweisen', ['nein', 'ja']],
	['overcurrent_enable', 'Überstromabschaltung', ['aus', 'ein']],
];
const optText = (name, v) => v === undefined ? '–' : v + ' – ' + ((paramOpts(name) || [])[v] || '?');
const origText = ([n, , o], v, info) => v === undefined ? '–' : o ? (o[v] || v)
	: paramOpts(n) ? optText(n, v) : v + ((info && info.unit) ? ' ' + info.unit : '');
const netOf = (c) => c && (c.net_dhcp ? 'automatisch (DHCP)'
	: 'fest ' + c.net_ip + ', Maske ' + c.net_netmask + ', Gateway ' + c.net_gateway);
const NET_KEYS = ['net_dhcp', 'net_ip', 'net_netmask', 'net_gateway'];

function FrontRing({ outputs }) {
	const lit = FRONT.filter(([, , bit]) => (outputs >> bit) & 1);
	const col = lit.length ? lit.map((f) => f[3]) : ['none'];
	return html`<svg class="wiz-ring" viewBox="0 0 120 120" role="img" aria-label=${'Leuchtring jetzt: ' + (lit.map((f) => f[0]).join(' und ') || 'aus')}>
		${col.map((c, i) => html`<circle cx="60" cy="60" r="42" fill="none" stroke-width="14" class=${c === 'none' ? 'ring-off' : ''}
			stroke=${c === 'none' ? undefined : c} stroke-dasharray=${col.length > 1 ? (264 / col.length) + ' 264' : undefined}
			transform=${'rotate(' + (-90 + i * 360 / col.length) + ' 60 60)'} />`)}
		<text x="60" y="65" class="sw-sub" text-anchor="middle">${lit.map((f) => f[0]).join(' + ') || 'aus'}</text>
	</svg>`;
}

function Wizard({ setupDone, onDone }) {
	const [step, setStep] = useState(0);
	const [vals, setVals] = useState({});
	const [read, setRead] = useState(false);
	const [modbus, setModbus] = useState(null); // null = noch nicht gelesen
	const [sys, setSys] = useState(null);
	const [info, setInfo] = useState([]);
	const [pick, setPick] = useState(null); // gewaehlte Zeilen fuer die Uebernahme
	const loadSys = () => api('/system/config').then((c) => { setSys(c.saved); return c.saved; });
	useEffect(() => {
		loadSys().then((c) => {
			setModbus(!!c.modbus_enable);
			setRead(!!c.setup_read);
		}).catch(() => {});
		api('/evse/param_info').then(setInfo).catch(() => {});
	}, []);
	const setReadOn = async (on) => {
		setRead(on);
		try { await post('/system/config', { setup_read: on }); setMsg(null); }
		catch (e) { setRead(!on); setMsg({ ok: false, text: e.message }); }
	};
	const setModbusOn = async (on) => {
		try {
			await post('/system/config', { modbus_enable: on });
			setModbus(on);
			setMsg({ ok: true, text: on ? 'Modbus TCP eingeschaltet' : 'Modbus TCP ausgeschaltet' });
		} catch (e) { setMsg({ ok: false, text: e.message }); }
	};
	const [msg, setMsg] = useState(null);
	const [orig, setOrig] = useState(null); // null = noch nicht gelesen
	useEffect(() => { api('/system/original').then(setOrig).catch(() => setOrig({ available: false })); }, []);
	const load = () => api('/evse/params').then(setVals).catch(() => { /* Verbindung zeigt der Kopf */ });
	useEvery(load, 2000);
	const first = !setupDone;
	const go = (n) => { setStep(n); setMsg(null); scrollTo(0, 0); };
	const canNext = step !== 0 || read;
	const dip = vals.dip_override, rotary = vals.rotary, ld = vals.in_function_ld;
	const dipOn = (n) => dip !== undefined && (dip >> (n - 1)) & 1;
	const hints = dip === undefined ? [] : switchHints(dip, rotary, ld);
	const applyWallbe = async () => {
		try { await post('/evse/params', FRONT_WALLBE); setMsg({ ok: true, text: 'Vorlage übernommen' }); load(); }
		catch (e) { setMsg({ ok: false, text: e.message }); }
	};
	const ov = orig && orig.params || {};
	const net = orig && orig.network;
	const pinfo = (n) => info.find((p) => p.name === n);
	// uebernehmbar: im Original vorhanden und im Bereich der Steuerung
	const usable = (n) => {
		const p = pinfo(n), v = ov[n];
		return v !== undefined && (!p || (v >= p.min && v <= p.max));
	};
	const differs = (n) => vals[n] !== undefined && ov[n] !== undefined && vals[n] !== ov[n];
	const netDiffers = !!(net && sys && (!!net.net_dhcp !== !!sys.net_dhcp
		|| (!net.net_dhcp && NET_KEYS.slice(1).some((k) => net[k] !== sys[k]))));
	const origDiff = ORIG_ROWS.filter(([n]) => differs(n) && usable(n)).length + (netDiffers ? 1 : 0);
	// Vorauswahl: alle abweichenden, uebernehmbaren Zeilen
	const sel = pick || new Set(ORIG_ROWS.filter(([n]) => differs(n) && usable(n)).map(([n]) => n)
		.concat(netDiffers ? ['net'] : []));
	const toggle = (n, on) => { const x = new Set(sel); on ? x.add(n) : x.delete(n); setPick(x); };
	const importOrig = async () => {
		const body = {};
		ORIG_ROWS.forEach(([n]) => { if (sel.has(n)) body[n] = ov[n]; });
		const bad = [];
		let restart = false;
		try {
			if (Object.keys(body).length) {
				try { await post('/evse/params', body); } catch (e) {
					const errs = e.body && e.body.errors;
					if (!errs) throw e;
					Object.entries(errs).forEach(([k, v]) => bad.push(k + ' (' + v + ')'));
				}
			}
			if (sel.has('net') && net) {
				const nb = { net_dhcp: !!net.net_dhcp };
				if (!net.net_dhcp) NET_KEYS.slice(1).forEach((k) => { nb[k] = net[k]; });
				const r = await post('/system/config', nb);
				restart = !!r.restart_required;
			}
			const n = Object.keys(body).length - bad.length + (sel.has('net') ? 1 : 0);
			setMsg({ ok: !bad.length, text: n + ' Einstellung' + (n === 1 ? '' : 'en') + ' übernommen'
				+ (bad.length ? '; nicht übernommen: ' + bad.join(', ') : '')
				+ (restart ? '. Die Netzwerkeinstellungen wirken nach dem nächsten Neustart.' : '') });
			setPick(new Set());
			load();
			loadSys().catch(() => {});
		} catch (e) { setMsg({ ok: false, text: e.message }); }
	};
	const setLdPulse = async () => {
		try { await post('/evse/params', { in_function_ld: 22 }); setMsg({ ok: true, text: 'Eingang LD auf Impuls gestellt' }); load(); }
		catch (e) { setMsg({ ok: false, text: e.message }); }
	};
	const finish = async () => {
		try {
			await post('/system/config', { setup_done: true });
			onDone();
			location.hash = '#/';
		} catch (e) { setMsg({ ok: false, text: e.message }); }
	};

	const body = [
		// 1 Hinweise
		() => html`
			<p>Wallfree ist freie Software und ersetzt die Firmware der Ladesteuerung. Sie wird ohne jede
				Gewährleistung bereitgestellt.</p>
			<ul>
				<li>Anschluss und Änderungen an der Ladestation nur durch eine Elektrofachkraft.</li>
				<li>Der Assistent zeigt die wichtigsten Einstellungen, die sich gegenüber der
					Originalfirmware unterscheiden können: Modbus, bisherige Einstellungen, Schalter und Frontanzeige.</li>
				${first && html`<li>Bis zum Abschluss lädt die Ladestation nicht.</li>`}
			</ul>
			<label class="check"><input type="checkbox" checked=${read}
				onChange=${(e) => setReadOn(e.target.checked)} />
				Gelesen und verstanden</label>
			<${Msg} m=${msg} />`,
		// 2 Modbus
		() => html`
			<p>Wallfree emuliert die Schnittstellensprache von Tinkerforge WARP. Unter evcc ist das die
				Vorlage <code>tinkerforge-warp-ws</code>.</p>
			<p>Zusätzlich lässt sich Modbus TCP einschalten, wie bei den Ladestationen von wallbe bzw.
				Compleo. Das brauchst du nur, wenn du die Wallbox wie vorher über Modbus ansprechen möchtest
				(z. B. mit der evcc-Vorlage <code>wallbe</code>, Home Assistant oder ioBroker mit Modbus-Verbindung).</p>
			<label class="check"><input type="checkbox" checked=${!!modbus} disabled=${modbus === null}
				onChange=${(e) => setModbusOn(e.target.checked)} />
				Modbus TCP wie wallbe/Compleo einschalten (Port 502)</label>
			${modbus && html`<div class="wiz-note warn"><b>Achtung:</b> Modbus TCP kennt keine Anmeldung. Jedes
				Gerät im Netz kann dann Ladestrom und Freigabe setzen, Einstellungen ändern und die Messwerte
				lesen. Nur in einem
				vertrauenswürdigen Netz einschalten und nur, wenn der Energiemanager es braucht.</div>`}
			<${Msg} m=${msg} />
			<p class="muted msg">Wirkt sofort; später änderbar unter Einstellungen → Modbus.</p>`,
		// 3 Bisherige Einstellungen
		() => orig === null ? html`<p class="muted">Lese …</p>` : !orig.available ? html`
			<div class="wiz-note ok">Keine Einstellungen der Originalsteuerung gefunden (z. B. nach einem
				Werksreset der Originalfirmware). Dieser Schritt entfällt.</div>` : html`
			<p>Die Originalsteuerung hat ihre Einstellungen in einem eigenen Speicherbereich abgelegt, den
				Wallfree nicht überschreibt. Die Tabelle zeigt alle Einstellungen, die Wallfree daraus übernehmen
				kann. Übernommen werden nur die angehakten Zeilen; abweichende sind hervorgehoben und
				vorausgewählt.</p>
			<table class="wiz-front wiz-orig"><tr><th></th><th></th><th>bisher</th><th>jetzt</th></tr>
				${ORIG_ROWS.map((row) => {
					const [n, t] = row, ok = usable(n);
					return html`<tr class=${differs(n) ? 'act' : ''}>
						<td><input type="checkbox" aria-label=${t + ' übernehmen'} disabled=${!ok}
							checked=${ok && sel.has(n)} onChange=${(e) => toggle(n, e.target.checked)} /></td>
						<td>${t}</td><td>${origText(row, ov[n], pinfo(n))}${!ok && ov[n] !== undefined
							? html` <span class="muted">(hier nicht zulässig)</span>` : ''}</td>
						<td>${origText(row, vals[n], pinfo(n))}</td></tr>`;
				})}
				<tr class=${netDiffers ? 'act' : ''}>
					<td><input type="checkbox" aria-label="Netzwerk übernehmen" disabled=${!net}
						checked=${!!net && sel.has('net')} onChange=${(e) => toggle('net', e.target.checked)} /></td>
					<td>Netzwerk</td><td>${netOf(net) || '–'}</td><td>${netOf(sys) || '–'}</td></tr></table>
			<div class="row actions"><button class=${sel.size ? 'primary' : ''} disabled=${!sel.size}
				onClick=${importOrig}>Ausgewählte übernehmen (${sel.size})</button></div>
			${!origDiff && html`<div class="wiz-note ok">Die Einstellungen entsprechen der Originalsteuerung.</div>`}
			<${Msg} m=${msg} />
			<p class="muted msg">Die Netzwerkeinstellungen (feste Adresse oder DHCP) wirken nach dem nächsten
				Neustart; mit übernommener fester Adresse ist die Ladestation dann unter ihrer bisherigen
				Adresse erreichbar.</p>`,
		// 4 Schalter
		() => html`
			<p>So stehen Drehschalter und DIP-Schalter gerade (gelesen beim letzten Start):</p>
			<div class="wiz-two"><${SwitchPicture} dip=${dip} rotary=${rotary} />
				<div>${hints.length ? hints.map(([c, t, fix]) => html`<div class=${'wiz-note ' + c}>${t}
					${fix === 'ld' && html`<div class="row"><button onClick=${setLdPulse}>LD auf „Impuls“ stellen</button></div>`}</div>`)
					: html`<div class="wiz-note ok">Keine Auffälligkeiten.</div>`}
					<p class="muted msg">Den Drehschalter nicht höher stellen, als Zuleitung, Absicherung,
						Schütz und Ladekabel zulassen. Die Steuerung liest die Schalter nur beim Start: nach einer
						Änderung neu starten.</p>
					<div class="row"><button onClick=${() => restart(setMsg)}>Neu starten und Schalter einlesen</button></div>
					<${Msg} m=${msg} /></div></div>
			<table class="wiz-dip"><tr><th>DIP</th><th>Stellung</th><th>Wirkung, wenn an</th></tr>
				${DIP_TEXT.map((t, i) => html`<tr class=${dipOn(i + 1) ? 'act' : ''}><td>D${i + 1}</td>
					<td>${dip === undefined ? '–' : dipOn(i + 1) ? 'an' : 'aus'}</td><td>${t}</td></tr>`)}</table>
			<h3>Typische Einstellungen</h3>
			<table>${DIP_TYPICAL.map(([t, l]) => {
				const mask = l.reduce((m, n) => m | (1 << (n - 1)), 0);
				return html`<tr class=${dip === mask ? 'act' : ''}><td>${t}</td><td class="num">${l.map((n) => 'D' + n).join(', ')}
					${dip === mask ? html` <b class="ok">✓</b>` : ''}</td></tr>`;
			})}</table>`,
		// 5 Frontanzeige
		() => html`
			<p>Der Leuchtring der wallbe Eco 2.0 hängt an drei Ausgängen der Steuerung. Für jede Farbe lässt
				sich wählen, wann sie leuchtet.</p>
			<div class="wiz-two"><div>
				<table class="wiz-front">${FRONT.map(([farbe, out]) => {
					const n = 'out_function_' + out.toLowerCase();
					return html`<tr><td><i class="dot" style=${'background:' + FRONT.find((f) => f[1] === out)[3]}></i>
						${farbe} <span class="muted">(${out})</span></td>
						<td><${WizSelect} name=${n} value=${vals[n]} opts=${OUT_CODES} onSaved=${load} /></td></tr>`;
				})}</table>
				<div class="row actions"><button onClick=${applyWallbe}>Vorlage „wie wallbe Eco 2.0“</button></div>
				<p class="muted msg">Grün: bereit (beim Start blinkend) · Blau: Fahrzeug lädt · Rot: Störung.</p>
				<${Msg} m=${msg} /></div>
				<div class="center"><${FrontRing} outputs=${vals.outputs} /><div class="muted msg">jetzt</div></div></div>`,
		// 6 Fertig
		() => html`
			<table>
				<tr><td>Modbus TCP</td><td class="num">${modbus ? html`<span class="warn">ein</span>` : 'aus'}</td></tr>
				<tr><td>Drehschalter</td><td class="num">${rotary === undefined ? '–' : rotary < 10 ? ROTARY_A[rotary] : 'ungültig'}</td></tr>
				<tr><td>DIP an</td><td class="num">${dip === undefined ? '–' : dipText(dip)}</td></tr>
				<tr><td>Frontanzeige</td><td class="num wrap">${FRONT.map(([f, o]) => f + ': ' + (OUT_CODES[vals['out_function_' + o.toLowerCase()]] || '–')).join(' · ')}</td></tr>
			</table>
			${hints.some(([c]) => c !== 'ok') && html`<div class="wiz-note warn">Bei den Schaltern gibt es noch Hinweise (Schritt 4).</div>`}
			<p>Alles lässt sich später unter Einstellungen ändern; den Assistenten startet man erneut unter System.</p>`,
	];

	return html`<${Card} title="Einrichtungsassistent">
		<ol class="wiz-steps">${WIZ_STEPS.map((t, i) => html`<li class=${i === step ? 'sel' : i < step ? 'done' : ''}>
			<button onClick=${() => (i <= step || canNext) && go(i)} disabled=${i > step && !canNext}><b>${i + 1}</b><span>${t}</span></button></li>`)}</ol>
		<h3 class="wiz-title">${step + 1}. ${WIZ_STEPS[step]}</h3>
		${body[step]()}
		<div class="row actions wiz-nav">
			${step > 0 && html`<button onClick=${() => go(step - 1)}>Zurück</button>`}
			<span></span>
			${!first && step < WIZ_STEPS.length - 1 && html`<button onClick=${() => { location.hash = '#/'; }}>Abbrechen</button>`}
			${step < WIZ_STEPS.length - 1 ? html`<button class="primary" disabled=${!canNext} onClick=${() => go(step + 1)}>Weiter</button>`
				: html`<button class="primary" onClick=${finish}>Einrichtung abschließen</button>`}
		</div>
	<//>`;
}

// ------------------------------------------------------------ Rahmen

// Bereich in der Adresse (#/einstellungen/mqtt): Zurueck-Taste und Lesezeichen
const AREAS = [['', 'Übersicht'], ['status', 'Status'], ['einstellungen', 'Einstellungen'], ['system', 'System']];
const route = () => location.hash.replace(/^#\/?/, '').split('/');

function useRoute() {
	const [r, setR] = useState(route);
	useEffect(() => {
		const f = () => { setR(route()); scrollTo(0, 0); };
		addEventListener('hashchange', f);
		return () => removeEventListener('hashchange', f);
	}, []);
	return r;
}

// Wortmarke (Entwurf des Nutzers) als Text: passt sich Kopfhoehe und dunklem Modus an
// Verbindungszustand als Punkt am Logo (Nutzer 2026-10-27, Variante A); Text beim Zeigen
const Logo = ({ conn }) => html`<h1 class="logo"><a href="#/"><svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7" /><path d="M18.5 4 8 18h7l-2 10 11-14h-7z" /></svg>Wall<span>free</span>${conn
	&& html`<i class="conn dot ${conn.dot}" data-conn=${conn.text} title=${conn.title} aria-label=${conn.text}></i>`}</a></h1>`;

function Main() {
	const live = useLive();
	const [a, sub] = useRoute();
	// Firmware-Update: die Steuerung ist absichtlich weg, die Seite bleibt bedienbar
	const [updating, setUpdating] = useState(false);
	const [expert, setExpertState] = useState(loadExpert);
	const setExpert = (on) => { saveExpert(on); setExpertState(on); };
	const area = AREAS.some(([k]) => k === a) || a === 'einrichtung' ? a : '';
	// Bis zum Abschluss der Einrichtung (SOLL-SETUP-02): Einrichtungsassistent
	const [setupDone, setSetupDone] = useState(true);
	useEffect(() => {
		api('/system/config').then((c) => {
			setSetupDone(!!c.saved.setup_done);
			if (!c.saved.setup_done) location.hash = '#/einrichtung';
		}).catch(() => {});
	}, []);
	const dot = updating ? 'warn' : live.online ? 'ok' : live.online === false ? 'bad' : '';
	const conn = updating ? 'Update läuft …' : live.online ? 'verbunden'
		: live.online === false ? 'getrennt' : '…';
	return html`
		<header>
			<div class="hbar">
				<${Logo} conn=${{ dot, text: conn, title: conn + (live.mode === 'live' ? ' – live (WebSocket)'
					: live.mode === 'poll' ? ' – Abfrage alle 2 s' : '') }} />
				<nav class="top">${AREAS.map(([k, t]) => html`<a href=${'#/' + k} class=${area === k ? 'sel' : ''}>${t}</a>`)}</nav>
			</div>
			${!setupDone && area !== 'einrichtung' && html`<div class="banner warn">Einrichtung nicht abgeschlossen – die Ladestation lädt nicht. <a href="#/einrichtung">Zum Assistenten</a></div>`}
			${updating ? html`<div class="banner warn">Update läuft – die Steuerung startet neu, bitte warten.</div>`
				: live.online === false && html`<div class="banner bad">Verbindung zur Wallbox getrennt – angezeigte Werte sind nicht aktuell.</div>`}
		</header>
		<main class=${live.online === false && !updating ? 'offline' : ''}>
			${area === 'einrichtung' ? html`<${Wizard} setupDone=${setupDone} onDone=${() => setSetupDone(true)} />`
				: area === 'status' ? html`<${Status} live=${live} expert=${expert} />`
				: area === 'einstellungen' ? html`<${Settings} sub=${sub} live=${live} expert=${expert} />`
				: area === 'system' ? html`<${SystemPage} onBusy=${setUpdating} expert=${expert} setExpert=${setExpert} />`
				: html`<${Overview} live=${live} />`}
		</main>`;
}

// Anmeldeformular (SOLL-API-46): beim ersten Aufruf, nach Ablauf der Sitzung (Neustart, Update,
// Werksreset, 24 h ohne Anfrage, geaenderte Zugangsdaten in einem anderen Tab) und nach dem
// Abmelden; waehrend der Sperre mit Restzeit
function Login({ lost, expired, onIn }) {
	const [u, setU] = useState('');
	const [p, setP] = useState('');
	const [msg, setMsg] = useState(lost && lost.out ? { ok: true, text: 'Abgemeldet.' } : null);
	const [until, setUntil] = useState(lost ? lost.until : 0);
	const [now, setNow] = useState(Date.now());
	const [busy, setBusy] = useState(false);
	const wait = Math.ceil((until - now) / 1000);
	useEffect(() => {
		if (wait <= 0) return undefined;
		const t = setTimeout(() => setNow(Date.now()), 1000);
		return () => clearTimeout(t);
	}, [now, until]);
	const submit = async (ev) => {
		ev.preventDefault();
		setBusy(true);
		setMsg(null);
		try {
			const r = await login(u, p);
			if (r.ok) { onIn(await r.json()); return; }
			if (r.status === 429) {
				setUntil(Date.now() + parseInt(r.headers.get('Retry-After') || '0', 10) * 1000);
				setNow(Date.now());
			} else {
				setMsg({ ok: false, text: r.status === 401 ? 'Benutzer oder Passwort falsch.' : r.status + ' ' + r.statusText });
			}
		} catch (e) { setMsg({ ok: false, text: 'Keine Verbindung: ' + e.message }); }
		setBusy(false);
	};
	return html`<header><div class="hbar"><${Logo} /></div></header><main><${Card} title="Anmelden">
		${expired && !(lost && lost.out) && html`<p class="msg">Die Anmeldung ist abgelaufen, zum Beispiel nach einem Neustart,
			einem Firmware-Update oder einem Werksreset.</p>`}
		<form onSubmit=${submit}>
			<label>Benutzer<input value=${u} onInput=${(e) => setU(e.target.value)} autocomplete="username" autofocus /></label>
			<label>Passwort<input type="password" value=${p} onInput=${(e) => setP(e.target.value)} autocomplete="current-password" /></label>
			<button class="primary" type="submit" disabled=${busy || wait > 0 || !u || !p}>Anmelden</button>
		</form>
		${wait > 0 && html`<p class="warn msg">Zu viele Fehlversuche von diesem Gerät. Die Steuerung nimmt die Anmeldung in ${wait} s wieder an.</p>`}
		<${Msg} m=${msg} />
	<//></main>`;
}

function App() {
	const [cred, setCred] = useState(null);
	const [err, setErr] = useState(null);
	const [lost, setLost] = useState(authLost);
	const [expired, setExpired] = useState(false);
	const [q, setQ] = useState(null);
	const had = useRef(false); // schon angemeldet gewesen: Hinweis auf abgelaufene Anmeldung
	useEffect(() => {
		onAuthLost = (l) => { setExpired(had.current); setCred(null); setLost(l); };
		onAsk = setQ;
		api('/credentials').then((c) => { had.current = true; setCred(c); })
			.catch((e) => { if (!authLost) setErr(e.message); });
	}, []);
	const onIn = (c) => { authLost = null; had.current = true; setLost(null); setErr(null); setExpired(false); setCred(c); };
	const answer = (yes) => { q.res(yes); setQ(null); };
	let page;
	if (lost) page = html`<${Login} lost=${lost} expired=${expired} onIn=${onIn} />`;
	else if (err) page = html`<p class="pad bad">Keine Verbindung: ${err}</p>`;
	else if (!cred) page = html`<p class="pad muted">Lade …</p>`;
	else if (cred.must_change) page = html`<header><div class="hbar"><${Logo} /></div></header><main><${Credentials} first=${true} /></main>`;
	else page = html`<${Main} />`;
	return html`${page}${q && html`<${Ask} q=${q} done=${answer} />`}`;
}

render(html`<${App} />`, document.getElementById('app'));
