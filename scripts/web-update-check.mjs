// SPDX-License-Identifier: Apache-2.0
// Browser-Durchlauf des Firmware-Updates (SOLL-BOOT-32) gegen die Simulation mit dem Ersatz-
// Bootloader (scripts/bootloader-sim.py, WALLFREE_SIM_BOOTLOADER, sim-run.sh setzt ihn).
// headless Chrome ueber das DevTools-Protokoll wie scripts/web-browser-check.mjs.
// Zugangsdaten muessen bereits geaendert sein.
//   node scripts/web-update-check.mjs <http-port> <user> <passwort> <ausgabeverzeichnis>
// Prueft: Vorpruefung (Wallfree-Abbild mit Version, ungueltige Datei, falscher Prozessor), Ablauf bis
// "Update erfolgreich" (Pruefsumme verglichen, SOLL-BOOT-35). Mit langsamem Ersatz-Bootloader
// (WALLFREE_SIM_BOOTLOADER_RATE=5000) prueft der Lauf auch, dass die Seite waehrend des Uploads
// nichts anderes abfragt (das braeche ihn ab). Mit fuenftem Argument "stoerer" schickt der Lauf
// waehrend des ersten Uploads selbst eine Abfrage (wie Node-RED am zweiten Geraet): die Seite muss den
// Abbruch erkennen und neu hochladen ("Versuch 2 von 3").
// Ergebnis: Screenshots, update.json, Exitcode 1.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { crc32 } from 'node:zlib';

const [port, user, pass, outdir, mode] = process.argv.slice(2);
const stoerer = mode === 'stoerer';
const base = `http://127.0.0.1:${port}/`;
const dbg = 9334;
const prof = mkdtempSync(outdir + '/chrome-');
const chrome = spawn('google-chrome-stable', ['--headless=new', `--remote-debugging-port=${dbg}`,
	`--user-data-dir=${prof}`, '--no-first-run', '--window-size=1100,1200', 'about:blank'],
	{ stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let targets;
for (let i = 0; i < 50; i++) {
	try { targets = await (await fetch(`http://127.0.0.1:${dbg}/json`)).json(); break; } catch { await sleep(200); }
}
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const pending = new Map();
const dialogs = [];
ws.addEventListener('message', (m) => {
	const d = JSON.parse(m.data);
	if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); return; }
	if (d.method === 'Runtime.bindingCalled') {
		if (d.params.name === 'wfDialog') dialogs.push(d.params.payload);
		if (d.params.name === 'wfLogin') fillLogin(user, pass);
	}
	if (d.method === 'Fetch.authRequired') {
		send('Fetch.continueWithAuth', { requestId: d.params.requestId,
			authChallengeResponse: { response: 'ProvideCredentials', username: user, password: pass } });
	} else if (d.method === 'Fetch.requestPaused') {
		send('Fetch.continueRequest', { requestId: d.params.requestId });
	} else if (d.method === 'Page.javascriptDialogOpening') {
		dialogs.push(d.params.message);
		send('Page.handleJavaScriptDialog', { accept: true });
	}
});
function send(method, params = {}) {
	return new Promise((r) => { pending.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
}
const evalJs = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result.result.value;
const shot = async (name) => {
	const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
	writeFileSync(`${outdir}/${name}.png`, Buffer.from(r.result.data, 'base64'));
};
const text = () => evalJs('document.body.innerText');
const click = (label) => evalJs(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); if (!b) return false; b.click(); return true; })()`);

// Testabbild: gueltiger Start, Kennung mit der laufenden Version, Anhang mit Laenge und CRC32
// wie scripts/image-trailer.py (SOLL-BOOT-35); die Simulation meldet danach die CRC der Datei
function image(version, sp = 0x20020000, soc = 'stm32f207') {
	const tag = Buffer.from('WALLFREE-IMAGE:' + version + '\0' + (soc ? 'WALLFREE-SOC:' + soc + '\0' : ''));
	const n = (60000 + tag.length + 3) & ~3;
	const b = Buffer.alloc(n + 16);
	for (let i = 8; i < 60000; i++) b[i] = (i * 13) & 0xff;
	b.writeUInt32LE(sp, 0);
	b.writeUInt32LE(0x08010201, 4);
	tag.copy(b, 60000);
	b.writeUInt32LE(0x474D4957, n);
	b.writeUInt32LE(n, n + 4);
	b.writeUInt32LE(crc32(b.subarray(0, n)) >>> 0, n + 8);
	b.writeUInt32LE(~0x474D4957 >>> 0, n + 12);
	const f = `${outdir}/test-${sp.toString(16)}-${soc}.bin`;
	writeFileSync(f, b);
	return f;
}
async function choose(file) {
	const doc = await send('DOM.getDocument', { depth: -1 });
	const q = await send('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector: 'input[type=file]' });
	await send('DOM.setFileInputFiles', { nodeId: q.result.nodeId, files: [file] });
	await sleep(500);
}

// Anmeldeformular und Rueckfragen der Seite (F46): ein Beobachter in der Seite meldet sie ueber
// Bindings; das Skript fuellt das Formular mit den aktuellen Zugangsdaten bzw. bestaetigt
const PAGE_HOOKS = `new MutationObserver(() => {
	const m = document.querySelector('.modal');
	if (m && !m.dataset.seen) { m.dataset.seen = 1; wfDialog(m.querySelector('p').innerText);
		setTimeout(() => m.querySelector('button.primary').click(), 50); }
	const p = document.querySelector('input[autocomplete=current-password]');
	if (p && !p.dataset.auto) { p.dataset.auto = 1; wfLogin(''); }
}).observe(document, { childList: true, subtree: true });`;
const fillLogin = (u, p) => evalJs(`(() => {
	const set = (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); };
	set(document.querySelector('input[autocomplete=username]'), ${JSON.stringify(u)});
	set(document.querySelector('input[autocomplete=current-password]'), ${JSON.stringify(p)});
	setTimeout(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Anmelden').click(), 50);
})()`);
const installHooks = async () => {
	await send('Runtime.addBinding', { name: 'wfDialog' });
	await send('Runtime.addBinding', { name: 'wfLogin' });
	await send('Page.addScriptToEvaluateOnNewDocument', { source: PAGE_HOOKS });
};

await send('Page.enable');
await installHooks();
await send('Runtime.enable');
await send('DOM.enable');
await send('Fetch.enable', { handleAuthRequests: true, patterns: [{ urlPattern: '*' }] });

const out = {};
await send('Page.navigate', { url: base + '#/system' });
await sleep(3000);
const version = await evalJs("fetch('/system/info').then((r) => r.json()).then((j) => j.firmware + '+' + j.build)");
out.version = version;
await choose(image(version, 0xffffffff));
out.bad = await text();
await choose(image(version, 0x20020000, 'stm32f437'));
out.wrongSoc = await text();
await choose(image(version));
out.good = await text();
await shot('1-update-auswahl');
out.started = await click('Update starten');
let t = '';
const head = "(() => { const b = document.querySelector('header .banner'); return (b ? b.innerText.trim() : '') + '|' + document.querySelector('main').className; })()";
out.heads = [];
out.sawRetry = false;
let upSince = 0;
for (let i = 0; i < 120 && !/Update (erfolgreich|fehlgeschlagen)|antwortet nicht|meldet sich nicht|abgebrochen/.test(t); i++) {
	await sleep(1000);
	t = await text();
	out.heads.push(await evalJs(head));
	if (i === 6) await shot('2-update-laeuft');
	if (t.includes('Versuch 2 von 3')) out.sawRetry = true;
	// Stoerer: 4 s nach Beginn des Uebertragens (Loeschen 2,3 s) eine fremde Abfrage
	if (stoerer && !out.disturbed && t.includes('Übertragen …')) {
		upSince = upSince || i;
		if (i - upSince >= 4) {
			out.disturbed = (await fetch(base + 'system/info').then((r) => r.status).catch((e) => String(e)));
		}
	}
}
out.done = t;
out.dialogs = dialogs;
await shot('3-update-fertig');
await sleep(4000); // Seite laedt nach Erfolg neu
out.after = await text();
writeFileSync(`${outdir}/update.json`, JSON.stringify(out, null, 1));
ws.close();
chrome.kill();

const checks = [
	['Vorpruefung lehnt ungueltige Datei ab', out.bad.includes('Kein Firmware-Abbild')],
	['Vorpruefung erkennt Wallfree mit Version', out.good.includes('Wallfree ' + version.replace('+', ' (Build ') + '), STM32F207')],
	['Vorpruefung lehnt Abbild fuer den anderen Prozessor ab', out.wrongSoc.includes('Abbild für STM32F437, diese Steuerung hat einen STM32F207')],
	['Rueckfrage nennt die Version', dialogs.length === 1 && dialogs[0].includes(version.split('+')[0])],
	['Ablauf bis Erfolg', out.done.includes('Update erfolgreich')],
	['waehrend des Updates: Hinweisleiste "Update laeuft", nie ausgegraut',
		out.heads.some((h) => h.startsWith('Update läuft')) && !out.heads.some((h) => h.endsWith('|offline'))],
	['nach Neuladen: letztes Update erfolgreich', out.after.includes('Letztes Update') && out.after.includes('erfolgreich')],
];
if (stoerer) {
	checks.push(['Stoerer: Abfrage waehrend des Uploads gesendet', out.disturbed !== undefined]);
	checks.push(['Stoerer: Abbruch erkannt, Versuch 2 von 3', out.sawRetry]);
} else {
	// Der Ersatz-Bootloader haelt die Verbindung nach dem Upload offen wie die Steuerung
	checks.push(['gelungener Upload ohne zweiten Versuch', !out.sawRetry]);
}
let fail = 0;
for (const [n, ok] of checks) {
	console.log((ok ? 'ok   ' : 'FAIL ') + n);
	if (!ok) fail++;
}
process.exit(fail ? 1 : 0);
