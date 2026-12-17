# Implementierungsstand

Stand: 2026-11-14. Auf dem Testgerät mit Prüfstecker und Schütz ohne Last geprüft
und auf einem zweiten Gerät mit Fahrzeug (Nissan Leaf, einphasig 16 A) und evcc, dort im
Dauerbetrieb ([Prüfungen auf der Steuerung](#prüfungen-auf-der-steuerung)). Bestandene Tests belegen keine elektrische Sicherheit. Rahmen und Begründungen: [Architektur](architektur.md);
Tests: [Test und Simulation](test-und-simulation.md).

## Überblick

| Bereich | Stand |
| --- | --- |
| Ladelogik (`lib/evse`) | vollständig nach Soll-Spezifikation, PC-getestet |
| Parameterspeicher (`lib/nvm`) | fertig, PC-getestet inkl. Stromausfall nach jedem Byte |
| API-Bausteine (`lib/api`) | fertig, PC-getestet |
| Energiezähler (`lib/meter`, Zählerthread, nur Anzeige) | fertig, PC-getestet, in der Simulation Ende-zu-Ende und gegen evcc geprüft; Modbus-Anbindung auf UART4 auf dem Testgerät gegen eine Zähler-Nachbildung und einen echten ABB B23 (ohne Laststrom) geprüft |
| MQTT-Client (`lib/api/mqtt.c`, `mqtt_task.c`) | fertig, PC-getestet, in der Simulation Ende-zu-Ende und auf dem Testgerät gegen Mosquitto geprüft |
| Modbus TCP wie wallbe (`lib/api/modbus.c`, `modbus_task.c`, F41) | umgesetzt, PC-getestet, in der Simulation Ende-zu-Ende mit einem Modbus-Client und mit evcc 0.83 (Typ `wallbe`); auf der Steuerung (drittes Gerät) mit einem Modbus-Client und mit evcc (Vorlage Wallbe Eco 2.0, Prüfstecker) geprüft |
| Anwendung (`app/`) | baut für `ev_cc_ac1` ohne Warnung; als PC-Simulation Ende-zu-Ende getestet; auf dem Testgerät unter Netzlast geprüft |
| Weboberfläche (`web/`) | fertig (Bereiche, Verlauf, Auswahllisten, Begriffe), Browser-Durchlauf in der Simulation, auf dem Testgerät im Einsatz |
| Einrichtungsassistent (F42, SOLL-SETUP-*) | umgesetzt: Ladesperre bis `setup_done`, Übernahme der Originaleinstellungen über HTTP; PC- und Ende-zu-Ende-getestet, auf der Steuerung noch nicht |
| evcc-Anbindung | gegen die Simulation geprüft (evcc 0.317.2), gegen das Testgerät mit Prüfstecker und Schütz (Stufe C6), gegen das zweite Gerät mit Fahrzeug (Stufe D, evcc 0.317.2 und 0.319.0 mit Patch für die Wartezeit nach dem Ausschalten) |
| Hardwareschicht (`hw_stm32.c`, `hw_gpio.c`) | auf dem Testgerät gestartet: Takt, Bootloader-Start, Ethernet/PHY, DIP/Drehschalter, CP-Messung (Ruhe, A, F), RCM-Selbsttest, alle fünf Eingänge, Ausgänge ER/LR/VR/CR (je 12 V), Verriegelung mit LD, Power-/Error-LED, Parameterspeicher, Reset-Taster/Werksreset; Schütz, PWM, Ready-LED mit Prüfstecker (Stufe C) |
| Update über den Bootloader (SOLL-SH-10, SOLL-BOOT-30..35) | umgesetzt und auf dem Testgerät geprüft (Weboberfläche, 20 s, Prüfsumme des Abbilds); Simulation mit nachgebildetem Bootloader Ende-zu-Ende und im Browser |

## Module der Ladelogik und Bausteine

Reines C99, getestet auf `native_sim/native/64` mit ztest.

| Datei | Inhalt | Anforderungen | Tests |
| --- | --- | --- | --- |
| [cp.c](../lib/evse/cp.c) | CP-Bandtabelle, Hysterese, Entprellung, CP ungültig, Diodenprüfung | SOLL-CP-01..07 | `tests/evse/meas` (evse_cp) |
| [pp.c](../lib/evse/pp.c) | PP-Klassen, 1-s-Übernahme, Kabelabweisung | SOLL-PP-01..06 | evse_pp |
| [din.c](../lib/evse/din.c) | Digitaleingänge, Hysterese, 2-Block-Entprellung, Funktionscodes 0..22 | SOLL-IO-10..12, 9.1, SOLL-FN-01..03 | evse_din |
| [current.c](../lib/evse/current.c) | Slot-Minimum, Stromsperre, 5-%-Modus, Tastgradregel | SOLL-CUR-01..22 | evse_current |
| [switches.c](../lib/evse/switches.c) | Drehschalter- und DIP-Dekodierung | 2.2, E11 | evse_current |
| [lock.c](../lib/evse/lock.c) | Verriegelungszyklus, LD permanent/gepulst, Option `unlock_check` | SOLL-LOCK-01..17, F27 | `tests/evse/prot` (evse_lock) |
| [rcm.c](../lib/evse/rcm.c) | Fehlerstrom-Latch, Selbsttest-Zeitfolge | SOLL-PROT-04..13 | evse_rcm |
| [ctm.c](../lib/evse/ctm.c) | Schützüberwachung Modi 0..4, im Aus und (Modi 1..3) im Ein; Statuswert `ct_sense` (Spannung an CT, Schütz Ist, in jedem Modus) | SOLL-PROT-20..23/25, 10.3 | evse_ctm |
| [charger.c](../lib/evse/charger.c) | Automat S0..S10, Vorrangliste, Weckfolge, Freigabe, Fehlermodell mit Historie (32 Ereignisse), LEDs, sicherer Zustand, Selbsttest auf Anforderung, geordnetes Ende vor Neustart (`evse_request_shutdown`) | 5, 9.2, 11, SOLL-PROT-01/41, SOLL-LOCK-20..41, SOLL-RT-20 | `tests/evse/charger` (evse_charger, evse_charger2: 45 Szenarien mit Simulationsmodell) |
| [outputs.c](../lib/evse/outputs.c) | Ausgangsfunktionen 0..42 | 9.3 | evse_outputs (Wahrheitstabelle aller Codes) |
| [param.c](../lib/evse/param.c) | Parametertabelle (Konfiguration, Laufzeit, Status) mit Name, Kennung, Herkunftsfeld, Einheit, Bereich, Default, Hilfetext; Schreiben mit Grenz-/Zustandspruefung und Fehlercode | 10, SOLL-PAR-01..03/40, E14, SOLL-API-20/30 | evse_param |
| [persist.c](../lib/evse/persist.c) | Laden/Speichern der Konfiguration und des Verriegelungs-Endzustands (465), Löschbedingung, Import aus Sektor 3 und Vorschau ohne Änderung (SOLL-SETUP-03) | SOLL-BOOT-04, SOLL-NVM-03/04/10, SOLL-PAR-03/40 | evse_persist |
| [nvm.c](../lib/nvm/nvm.c) | Log-Format in einer Löscheinheit: Anhängen, RAM-Puffer bei vollem Bereich, Verdichten, Formatieren, Erkennung unterbrochener Vorgänge | SOLL-NVM-01..05 | `tests/nvm` |
| [orig.c](../lib/nvm/orig.c) | Nur-Lese-Zugriff auf das Originalformat in Sektor 3 | SOLL-NVM-10 | nvm_orig (synthetisches Abbild) |
| [md5.c](../lib/api/md5.c), [digest.c](../lib/api/digest.c) | MD5 (RFC 1321), HTTP-Digest mit `qop=auth`: Challenge, Prüfung, zustandslose Nonces, Challenge nur für Seitenaufrufe (`wf_digest_want_challenge`) | SOLL-API-07 | `tests/api` (RFC-Vektoren, Rundlauf wie evcc) |
| [json.c](../lib/api/json.c) | JSON-Ausgabe mit Maskierung, Lesen flacher Objekte | 12.1 | api_json |
| [evse_api.c](../lib/api/evse_api.c) | `evse/state` (WARP-Abbildung), `external_current`, `limits`, alle Parameter lesen/schreiben, Parameterbeschreibung in Teilen | SOLL-API-03..05/30/32 | evse_api |
| [sysconf.c](../lib/api/sysconf.c) | Netz-, Zähler-, MQTT- und Systemparameter: Prüfung, JSON (Passwort `null`), Speicherkodierung (Kennungen 3010..3033), Korrektur widersprüchlicher Sätze beim Start, sofort wirksame Werte (ab 3020: `mqtt_*`, `ntp_*`, `mcu_temp_offset`, `modbus_enable`), Import der Originalfelder 404/315..326 | 10.1, F20, F25, F28, F30, SOLL-NVM-10 | api_sysconf |
| [modbus.c](../lib/api/modbus.c) | Modbus TCP ohne Netzwerk: Rahmen, Funktionscodes 1..6/15/16/23, Registertabelle der wallbe Eco 2.0 (Status, Fehlerbits, Zähler, Netz, Konfiguration über `orig_field`), Freigabe und Sollstrom auf Slot `external` mit Übernahme fremder Schreibzugriffe, Energie des Ladevorgangs | 12.8, SOLL-MB-02..22 | api_modbus |
| [mqtt.c](../lib/api/mqtt.c) | MQTT ohne Netzwerk: Versandregel je Topic (Vollversand nach Verbinden, Änderung per Prüfsumme, Mindestabstand mit Nachholen, Zyklus ohne Vergleich), Topicbildung, Befehlstabelle mit Retain-/Leer-/Laengenpruefung, Status-JSON | SOLL-MQTT-10/11/20/22/30 | api_mqtt |
| [reset.c](../lib/api/reset.c) | Resetgrund aus Flags und Backup-Code | SOLL-RT-14 | api_reset |
| [ratelimit.c](../lib/api/ratelimit.c) | Bremse gegen Passwort-Durchprobieren je Absenderadresse | SOLL-API-07 | api_ratelimit |
| [events.c](../lib/api/events.c) | Ereignisse aus dem Vergleich zweier Momentaufnahmen, Ringpuffer, JSON | SOLL-ERR-10 | api_events |
| [alog.c](../lib/api/alog.c) | Ereignisprotokoll: Ringpuffer (48, Backup-SRAM), Zusammenfassen wiederholter Fehlversuche, Löschen mit Eintrag, JSON in Teilen | SOLL-ERR-11..13 | api_alog |
| [meter.c](../lib/meter/meter.c) | Zähler: Modelltabellen (ABB B23, SDM630, SDM72D-M V2/V1), Dekodierung Float32/U16/U32/S32/U64 mit Ungültig-Kennungen, Plausibilität, Abfragezyklus mit Ruhepause, Wiederholung und Zusatzpause nach Timeout, Satzbildung, Zustand, Fehlerzähler, Ereignisse; Bus hinter `struct meter_bus` | SOLL-MTR-01/03..15 | `tests/meter` (meter) |
| [meter_sim.c](../lib/meter/meter_sim.c) | nur PC: Antworten eines Zählers je Modell (Tests, Simulation) | – | meter |
| [meter_json.c](../lib/api/meter_json.c) | `meters/0/value_ids`, `/values` (Tausendstel als Dezimalzahl, ungültig `null`), `/state` mit Fehlerzählern | SOLL-MTR-30/31 | meter |

## Anwendung und Hardwareschicht

Board `boards/phoenix/ev_cc_ac1`: STM32F207VE, 100 MHz (PLLN 200), RMII mit KSZ8081 im
25-MHz-Modus, Partitionen nach [Architektur](architektur.md#3-speicheraufteilung-und-parameterspeicher).
TIM1 und ADC1 stehen nicht im Board-Devicetree, weil die Anwendung sie direkt steuert.

Zweites Ziel `ev_cc_ac1/stm32f437xx` für die seltene Ausführung mit STM32F437VIT6 (2 MB Flash,
192 KB SRAM): gleiche Pins, gleicher Takt (100 MHz), gleiche Aufteilung der ersten 512 KB; der
Zephyr-Code nutzt dort die F4-Treiber (Ethernet-HAL v2, F4-Flash-Treiber), die Anwendung ist
unverändert. Diese Steuerung kommt mit einem anderen Bootloader des Herstellers (Anwendung ab
`0x08040000`); Wallfree braucht den F2-Bootloader in Sektor 0..2, aufgespielt per SWD. Auf einer
solchen Steuerung startet Wallfree mit dem F2-Bootloader und ist im Netz erreichbar
([Prüfprotokoll](pruefprotokoll.md#3-ausführung-mit-stm32f437-drittes-gerät)); Ladefunktionen
dort nicht geprüft.

| Datei | Inhalt | Anforderungen |
| --- | --- | --- |
| [main.c](../app/src/main.c) | Startablauf: GPIO, Parameterspeicher (ungültig -> neu anlegen), Reset-Taster 5 s -> Bereich löschen, gespeicherte Werte laden, DIP/Drehschalter, Messung, Threads | SOLL-BOOT-01..10/20 |
| [hw_stm32.c](../app/src/hw_stm32.c) | TIM1 CH1/PE9 (PSC 49, center-aligned Modus 1, ARR 1000, 1 kHz), ADC1 10 Ränge in zwei 5er-Gruppen (Rang 10 je Block abwechselnd Temperatursensor und VREFINT, umgeschaltet in der DMA-Unterbrechung, beide 480 Takte, sonst 28; SOLL-API-35), Start im TIM1-Update-Interrupt bei CNT < 50 bzw. > 950, DMA2 Stream0 zirkular 80 Worte, Skalierung wie Original; MCO1 = HSE an PA8; PA15-Resetimpuls 11 ms; frühe sichere Pinpegel; sicherer Zustand per Register | SOLL-RT-01..03, SOLL-IO-02, SOLL-BOOT-02/09, SOLL-RT-20 |
| [protect_diag.c](../app/src/protect_diag.c) | Zähler des Schutzpfads je Leitung (Interrupt ausgelöst, Interrupt verworfen, zyklisch zwei Messungen) und letzte Auslösung; `status` zeigt sie, jede neue Auslösung als Logmeldung mit Soll des Schützes | SOLL-PROT-15 |
| [hw_gpio.c](../app/src/hw_gpio.c) | alle Ein-/Ausgaenge aus `zephyr,user`; RCM-Flankeninterrupt bestätigt den Pegel etwa 100 µs (10 Lesungen, Störfilter F35), schaltet dann PE2 per Register ab und setzt den Schutzmerker (`protect_latch`), der Ein-Befehle sperrt; er löst sich erst, wenn der Automat das Schütz aus haben will; hält der Automat es ein, setzt er ERR-RCM-TRIP; PE0-Flankenzeitstempel; PB2 erst nach der ersten Ausgabe | SOLL-PROT-01/05, SOLL-IO-01/21 |
| [evse_task.c](../app/src/evse_task.c) | Schutzthread (Prio 0, 1 ms): RCM-Pegel, Überwachung Automat (100 ms) und Messblöcke (50 ms), IWDG 250 ms, Wartungsmodus für Flash-Löschen; Automatenthread (Prio 2, 10 ms und je Messblock); Ereigniserkennung; Fault-Handler: sicherer Zustand, Neustart | SOLL-RT-04/05/10..12/21 |
| [storage.c](../app/src/storage.c) | Flash-Adapter (Sektor 7 lesen/schreiben/loeschen, Sektor 3 nur lesen, Lage beim Bauen geprüft); Speicher-Thread (Prio 12): Verriegelungszustand speichern, Verdichten im sicheren Zustand; Werksreset, Import | SOLL-NVM-01..05/10, SOLL-RT-13, SOLL-BOOT-04/20/21 |
| [http_api.c](../app/src/http_api.c) | HTTP-Server Port 80: `/info/name`, `/info/features`, `/evse/state`, `/evse/external_current`, `/evse/limits`, `/evse/params`, `/evse/param_info`, `/evse/errors`, `/evse/errors/ack`, `/credentials`, `/system/config`, `/system/config_info`, `/system/restart`, `/system/update`, `/system/shell` (Konsole), `/system/info`, `/system/log`, `/system/log/clear`, `/mqtt/state`, mit Zähler `/meters/0/value_ids`, `/values`, `/state` (sonst 404); WebSocket `/ws` (bis 3 Clients, Push alle 100 ms bzw. sofort nach Schreibzugriffen, ein Topic je Rahmen, Topics `evse/state`, `evse/external_current`, `evse/limits`, `evse/event`, mit Zähler `meters/0/*` nach jedem Zyklus); Digest-Prüfung je Anfrage | SOLL-API-01..07/30..32, SOLL-ERR-10/11, SOLL-MTR-30/31, SOLL-MQTT-30 |
| [auth.c](../app/src/auth.c) | Zugangsdaten (HA1), Werkszugang, Passwortänderung, Nonce-Geheimnis je Start | SOLL-API-07 |
| [netcfg.c](../app/src/netcfg.c) | Geräte-MAC aus dem OTP (`0x1FFF7800`) vor DHCP, Netz-/Systemparameter, Hostname, DHCP oder feste Adresse; Ändern (atomar), Import; `mqtt_*` sofort in die laufende Konfiguration und MQTT neu verbinden; Netzwerk-LED PC2 | 10.1, F25, SOLL-LED-06, SOLL-MQTT-31 |
| [shell_evse.c](../app/src/shell_evse.c) | `status`, `param list [Anfang]/get/set`, `current`, `enable`, `avail`, `pause`, `pwm5`, `lock`, `unlock`, `errors [clear]`, `selftest`, `reboot`, `bootloader`, `boot` (Diagnose: RCC_CSR und BKP10..16 beim Start), `flashread` (Flash Sektor 0..6, OTP, Optionsbytes nur lesend, Base64, zeilenweise je 57 Byte ohne großen Puffer), `ack`, `nvm`, `meter`, `mqtt`, `modbus`, `sys list/set`, `threads` (Stack-Auslastung), `uptime`, `log [clear]`, `factory-reset confirm`, `import-original` | SOLL-SH-01..11/20..24, SOLL-MTR-33, SOLL-MQTT-32 |
| [log_ring.c](../app/src/log_ring.c) | Log-Backend in einen Ring von 2 KB im RAM (Zeitstempel, Stufe, nur `\n`), Ausgabe der jüngsten etwa 1,9 KB ab einer ganzen Zeile mit `log`; einziges Log-Backend der Steuerung | SOLL-SH-22 |
| [shell_web.c](../app/src/shell_web.c) | Shell-Backend der Konsole: führt eine Zeile im HTTP-Server-Thread aus (`shell_execute_cmd`), Ausgabe direkt in den Antwortpuffer der API (2 KB), ohne Echo, Farben und VT100; Kommandobaum als JSON in Teilen über Zephyrs internes `z_shell_cmd_get` (selbst deklariert, bei Zephyr-Updates prüfen) | SOLL-SH-19/23 |
| [sysinfo.c](../app/src/sysinfo.c) | Prozessortemperatur (`mcu_temp_dc`, SOLL-API-35), Resetgrund, Firmwarestand (Version und Build, im Abbild als `WALLFREE-IMAGE:<version>+<bau>`), Laufzeit, Ergebnis eines Updates (BKP12), Prüfung des eigenen Abbilds (CRC32 gegen den Anhang, ungültig -> ERR-INTERNAL); `GET /system/info` | SOLL-RT-14, SOLL-BOOT-32/33/35 |
| [meter_task.c](../app/src/meter_task.c) | Zählerthread (niedrigste Anwendungspriorität, Stack 1280 B, nicht überwacht), nur mit `meter_type` != 0; Momentaufnahme unter Sperre, Bus ohne Sperre; Ereignisse in den gemeinsamen Ringpuffer | SOLL-MTR-01/03/10..14 |
| CP-Aufnahme in [hw_stm32.c](../app/src/hw_stm32.c), `GET /evse/cp_scope` | ADC2 (CP+ IN0, CP- IN9, 28 Zyklen) per Software gestartet im TIM1-CC2-Interrupt (Prio wie TIM1-Update), DMA2 Stream2 Kanal 1, CCR2 = 60 + 8 i (t = 1000 - CCR2/2 us); Simulation aus dem Modell. Auf dem Testgerät geprüft (`6eb0e08`, 2026-10-27): Aufnahme gelingt, im Leerlauf Tastgrad 1000, CP+ 11,87..11,93 V; CC2 löst im zentrierten Modus 1 einmal je Periode aus | SOLL-API-34 |
| [timesync.c](../app/src/timesync.c), [ntp.c](../lib/api/ntp.c), [resolve.c](../app/src/resolve.c) | Uhrzeit per SNTP: Thread niedrigster Priorität (Stack 2048 B, nicht überwacht), Server nach SOLL-TIME-02, DNS asynchron ohne Heap (gemeinsam mit MQTT), Basis = Antwort minus Laufzeit, an das Protokoll weitergereicht | SOLL-TIME-01..04 |
| [modbus_task.c](../app/src/modbus_task.c) | Modbus-TCP-Server (niedrigste Anwendungspriorität, Stack 1536 B, nicht überwacht): Port nur mit `modbus_enable` offen (jede Sekunde geprüft, wirkt also sofort), `zsock_poll` über Port und 2 Verbindungen, Trennen nach 120 s ohne Anfrage, Senden ohne Warten; Energie des Ladevorgangs im Sekundentakt; Port 502, in der Simulation 5020 bzw. `--modbus-port` | SOLL-MB-01/02/05/23 |
| [mqtt_task.c](../app/src/mqtt_task.c) | MQTT-Thread (niedrigste Anwendungspriorität, Stack 2048 B, nicht überwacht): Verbinden mit Last Will, Neuverbindung 1..60 s, Takt 100 ms für Zustände und Ereignisse, Befehl `evse/external_current_update`, Status | SOLL-MQTT-01..04/10..12/20..23/30 |
| [meter_bus_modbus.c](../app/src/meter_bus_modbus.c) | nur Steuerung: Zephyr-Modbus-Client auf UART4 (`modbus0`, DE an PC12), Baudrate/Format aus den Parametern, Fehler auf Timeout/Rahmen/Ausnahme abgebildet | SOLL-MTR-02/04, F29 |
| [web/](../web/) | Werkszugang -> Zugangsdaten festlegen; Übersicht: Statusleiste (Zustand, Fehler, mit Zähler Leistung und Zählerstand), Ladestrom als Ring mit Vorgabe, letzte Ereignisse; Status: Verlauf, Ladestrom als Wertetabelle, Fehler mit Quittierung, Zählerwerte mit Fehlerzählern, Ereignisprotokoll, Ladelogik; Einstellungen: Laden (Parameter mit Bereich, Default, Herkunftsfeld, Hilfetext), Netzwerk, MQTT, Modbus (mit Warnung, ohne Rückfrage), Zähler (je mit Zustand, Passwortfeld nur schreibbar), Zugang; System: Firmware, Laufzeit, Resetgrund, letztes Update, Neustart, Firmware-Update (Vorprüfung der Datei, Ablauf mit Fortschritt) | SOLL-API-31/33, SOLL-ERR-10/11, SOLL-MTR-32, SOLL-MQTT-32 |
| [history.c](../lib/api/history.c), [history_task.c](../app/src/history_task.c) | Verlauf: Mittelwerte je 10 min im Ringpuffer (RAM), Ausgabe in Teilen; Abtastung je Sekunde auf der Systemworkqueue | SOLL-API-33 |
| [hw_sim.c](../app/src/hw_sim.c), [sim_host.c](../app/src/sim_host.c) | nur `native_sim`: Hardwaremodell mit simuliertem Zähler hinter `meter_bus.h` und Neustart per `execv` ([Test und Simulation](test-und-simulation.md)) | – |

Abbild: Der Build hängt an `zephyr.bin` 16 Byte an (Kennung, Länge, CRC32, [image-trailer.py](../scripts/image-trailer.py),
SOLL-BOOT-35) und bricht über 320 KB ab. **Nur `zephyr.bin` flashen**; `.hex`/`.elf` haben den
Anhang nicht, Wallfree sperrt dann das Laden.

Am Build geprüft: Systemtakt 100 MHz, Ladeadresse `0x08010000`, Interrupttabelle (TIM1_UP ->
`tim1_up_isr`, DMA2_Stream0 -> `dma2_s0_isr`, EXTI0/3/4/9_5 -> GPIO-Treiber, ETH ->
Ethernet-Treiber, UART4 -> UART-Treiber). CCR = ARR hält den Ausgang im Center-aligned-Modus dauerhaft auf 1 (CP
+12 V DC, RM0033 Abb. 98).

## Festlegungen

Punkte, die die Spezifikation offen ließ. Alle vom Nutzer bestätigt, außer wo
"zu bestätigen" steht.

### Ladelogik

| Punkt | Umsetzung | Grund |
| --- | --- | --- |
| ERR-CONFIG bei D6 ohne LD-Eingang | nur, wenn **D4 und D6** an sind | ohne D4 wird LD nie ausgewertet; ein Fehler würde das Laden grundlos sperren |
| CP-Status-Entprellung | Erzwingung durch Fehler mit 20 ms entprellt; F (Diode, Schütz, Verfügbarkeit) und E (CP ungültig) sofort | SOLL-CP-08 |
| RCM-Selbsttest | ERR_OUT führt während des **ganzen** Tests zum Fehlschlag (1.27 prüft nur bei 0/100 ms) | "jede Abweichung" (SOLL-PROT-10) |
| Abbruch des RCM-Selbsttests nach dem Testimpuls | Zustand "Abbruch läuft" bis 3,4 s nach Teststart: SWITCH_1/2 ausgeblendet, ERR_OUT wirksam; kein neuer Test, kein Weg zum Schütz in dieser Zeit | der Sensor fährt seinen Trip-Test zu Ende; dessen Auslösungen würden sonst als echter Fehlerstrom gewertet |
| Code 42 "Suspended EV" | S5 mit Status B, laufender PWM und vorherigem Laden im selben Steckvorgang | Bedeutung im Original nur aus dem 1.27-Webtext |
| Code 38 Nachlauf | aktiv bei Code-19-Eingang und Status A/B oder < 1 s nach Schütz-Aus | Ist-Spez. §12 |
| S9 bei CP A mit Schutzfehler | Entriegeln ist trotzdem erlaubt (Schütz aus), bis 4 Versuche | sonst bliebe der Stecker z. B. bei RCM-Sensorfehler verriegelt |
| Freigabe | verlangt **keinen** aktiven Fehler (strenger als das Original, das nur einzelne Fehler prüft) | SOLL-EN-02 |
| Entriegeln klemmt | nach 4 Fehlversuchen bleiben Zähler und ERR-UNLOCK bis zum nächsten Fahrzeug bzw. Neustart; keine weiteren Impulse; der misslungene Start-Entriegelungsversuch zählt mit | sonst Dauerversuche am blockierten Motor alle paar Sekunden (das Original versucht es endlos) |
| Unterspannung (F43/F44) | Merker `supply_ok`: unter 9,0 V sofort aus, über 10,0 V sofort an; nach dem Start aus bis zur ersten Messung über 10,0 V. Ohne `supply_ok` gesperrt: S1 -> S2, S3 -> S4/S5, Wiederverriegeln mit D9 in S8. Nach 100 ms unter 9,0 V ERR-SUPPLY (Bit 20, Klasse P, erzwingt CP E wie die anderen P-Fehler außer bei CP A), `selftest_passed` zurück; Löschen nach 2500 ms über 10,0 V. RCM-Auswertung (`evse_rcm_monitor`, Wiederholungstest) ausgesetzt bei `!supply_ok` und Schütz aus. Modbus kennt kein Bit dafür | die CP-Spannung bricht mit der 12-V-Versorgung zusammen; die Sperre wirkt deshalb sofort, der Abbruch erst nach 100 ms (Tests `test_supply_*`) |
| D9 ohne Verriegelungswunsch | S1 geht mit D9 nur bei ML = 1 nach S2 | sonst Pendeln S1 <-> S2 in jedem Zyklus |
| Ohne D4 bei CP A | S1 setzt ohne D4 und ohne D9 sofort UNLOCKED | SOLL-LOCK-01/23: sonst blieb `lock_state` nach dem Abstecken LOCKED (Connect-LED, evcc, Ausgangscodes falsch); Regression in `test_basic_charge_cycle` |

### Parameter

| Punkt | Umsetzung | Grund |
| --- | --- | --- |
| `external_current_default` | ab Werk 80000 = keine Einschränkung (F12) | Ohne Zutun soll die Box laden. Ein Startwert 0 wurde erprobt und verworfen: Ohne evcc würde dann nie geladen. Folge: Nach einem Neustart während des Ladens wirkt bis zur nächsten evcc-Änderung das Maximum (evcc sendet seinen Wert nicht erneut). Wer evccs Wert streng einhalten will, setzt den Parameter auf 0; evcc setzt dann beim nächsten Statuswechsel sofort neu. Sollwert, Grenzen und wirksamer Strom sind getrennt sichtbar (SOLL-API-32) |
| Speicherkennungen | Feldnummer des Originals, wo vorhanden (z. B. 525), sonst 1001.. (Konfiguration) bzw. 2000.. (Status); gespeichert werden nur Konfigurationswerte | |
| Wirksamkeit | Konfigurationsänderungen wirken sofort (`evse_apply_config()`); macht eine Änderung die Konfiguration widersprüchlich (z. B. LD-Funktion entfernt bei D4+D6), gilt sofort ERR-CONFIG und ein laufendes Laden endet | |
| Sonderparameter | `lock_state` (465) löst beim Schreiben einen echten Zyklus aus, nur in S1; `dip_override` (802) nur in S1; `hardware_limit_override` (801) nur absenken, 0 hebt auf | F3 |

### Parameterspeicher

| Punkt | Umsetzung | Grund |
| --- | --- | --- |
| Löschen | im Betrieb nur in S1 mit CP A, Schütz aus, ohne Verriegelungszyklus und RCM-Selbsttest; S0 nur vor dem Start der Ladelogik | in S0 laufen Selbsttest und Start-Entriegelung, deren Zeitfolge der stehende Bus stören würde |
| Ablauf des Verdichtens | Ladelogik per Sperre angehalten, Thread-/Messueberwachung ausgesetzt, IWDG auf Maximum (~32 s); CPU steht bis zu 4 s. CP bleibt +12 V (TIM1 läuft weiter), Schütz aus; ein in dieser Zeit angestecktes Fahrzeug wird danach erkannt | SOLL-NVM-04, SOLL-RT-13 |
| Auslöser des Verdichtens | ausstehende Werte, beschädigter Rest oder weniger als 4 KB frei; Prüfung jede Sekunde im Speicher-Thread | 128 KB reichen für rund 10 000 Änderungen |
| ungültiger Bereich beim Start | sofort neu angelegt, Werkseinstellungen, Meldung im Log und in `nvm`; kein Fehlerbit der Ladelogik | SOLL-NVM-05 verlangt nur eine Meldung |
| Import aus Sektor 3 | 409/412 aus dem unteren Byte (im Original 1-Byte-Felder); jede Übernahme über `evse_param_set`; ein fehlender Eintrag gilt als 0 (Shell: "im Original nicht gespeichert = 0"), auch bei 404 und einzelnen Oktetten; fehlen alle vier Oktette einer Adresse, bleibt der Wallfree-Wert; Netz: 404 (DHCP), 315..326 (IP/Maske/Gateway), alles oder nichts; Gerätename 310 wird nicht übernommen (Nutzer 2026-10-26) | SOLL-NVM-10; Belegung aus `wallbe2/analysis/web/lan.html`; fehlend = 0: [wallbe2 Parameterspeicher](../../wallbe2/docs/parameterspeicher.md#firmware-081-box-t-schreiben-nur-bei-aenderung) |
| Werksreset per Shell | `factory-reset confirm`, nur im sicheren Zustand, danach Neustart | einfachster Weg zu konsistenten Defaults |
| Zugangsdaten | ein Eintrag (HA1 + Benutzer, Kennung 3001) | ein Stromausfall darf Benutzer und HA1 nie trennen |

### API und Anmeldung

| Punkt | Umsetzung | Grund |
| --- | --- | --- |
| Werkszugang | Benutzer `admin`, Passwort `wallfree`; bis zur Änderung beantworten alle Ressourcen außer `/credentials` und der Oberfläche mit 403 (auch für evcc) | SOLL-API-07 nennt kein Passwort |
| Nonces | gelten bis zum Neustart (Geheimnis je Start), keine Ablaufzeit, keine Prüfung von `nc`; Nonce eines früheren Starts -> 401 mit `stale=true`; nach einem Neustart melden sich alle Clients neu an (Nutzer 2026-11-08) | evcc erneuert die Challenge nur nach einem 401 und dann ohne Rückfrage. Verworfen: Geheimnis über den Neustart retten oder am WebSocket veraltete Nonces annehmen (hilft nicht bei geändertem Passwort, schwächt die Anmeldung). Folge: mitgeschnittene Anfragen sind bis zum Neustart wiederholbar (ohne TLS ohnehin mitlesbar) |
| WebSocket-Anmeldung | vor dem Upgrade geprüft (Zephyr-Patch, Festlegung Zephyr-Patches): fehlende, falsche oder veraltete Anmeldung -> 401 mit Challenge, Sperre -> 429, Werkszugang -> 403, alle 3 Plätze belegt -> 503 mit `Retry-After: 5`; Körper JSON wie bei den übrigen Ressourcen, `Connection: close`, danach schließt der Server. Bestätigt (Nutzer 2026-11-08) | Ohne Patch sendet Zephyr 4.4.2 das 101 vor dem Anwendungs-Callback; die Anwendung konnte nur noch schließen. evcc sah einen gelungenen Aufbau, setzte seine Wartezeit zurück und versuchte es sofort erneut, nie mit neuer Challenge: am zweiten Gerät etwa 110 Versuche/s, bis evcc neu gestartet wurde (Prüfstecker, Befund 1) |
| Zephyr-Patches | `patches/zephyr/*.patch` auf dem Zephyr-Baum, angewendet mit `scripts/zephyr-patches.sh` (idempotent, `--check` nur prüfen); der Bau der Anwendung bricht ohne Patch mit Hinweis ab. `0001`: optionaler Callback `upgrade_cb` an `struct http_resource_detail_websocket`, läuft nach den Kopfzeilen und vor dem 101; Status 0 = annehmen, sonst wird die gesetzte Antwort gesendet und die Verbindung geschlossen. `0002`: `zsock_received_cb` verwirft ein Paket, wenn der Socket inzwischen geschlossen wurde (Fallstricke, Paketleck). `0003`: SysTick-Treiber verliert beim Neuprogrammieren keine Takte mehr (Fallstricke, Zeitverlust); der Ausgleich wird beim Start gegen `DWT_CYCCNT` gemessen (`CONFIG_CORTEX_M_SYSTICK_RELOAD_COMPENSATION_AUTO`, am Testgerät 3,0 Takte), `CONFIG_CORTEX_M_SYSTICK_RELOAD_COMPENSATION` = 3 in der Board-Konfiguration gilt nur, falls die Messung scheitert. Alle allgemein gehalten, damit sie sich bei Zephyr einreichen lassen (später, Nutzer 2026-11-08); bei Zephyr-Updates prüfen, ob sie noch nötig sind | Zephyr (auch `main`, 2026-11) hat keinen Haken vor dem Upgrade; das Paketleck ist in `main` ebenfalls nicht behoben (dort nur der Callback unter der Sperre gelesen); von `0003` ist die erste Hälfte in `main` (`4c04c7f73d6`), das Fenster zwischen Lesen und Löschen von `VAL` nicht |
| Bremse | 5 freie Fehlversuche je Adresse, dann 10 s, verdoppelt bis 5 min, 429 mit `Retry-After`; nur falsches Passwort zählt (fehlende Anmeldung und veraltete Nonce nicht) | |
| `error_state` | 1 = sonstiger Fehler (z. B. ERR-LOCK, CP ungültig), bei WARP unbelegt; Vorrang RCM > Schütz > Schalter/Konfiguration | WARP kennt keinen allgemeinen Fehlercode |
| `contactor_state` | aus dem Schütz-Soll (3/0); `contactor_error` 2 bzw. 6 bei ERR-CONTACTOR | keine Spannungsmessung vor/nach dem Schütz |
| `allowed_charging_current` | 0 ohne PWM, auch im gleichnamigen Statuswert | Spezifikation 12.1 |
| `POST /evse/params` | jeder Wert einzeln (nicht atomar); Syntaxfehler -> nichts geschrieben | Zustandsregeln stecken in den Schreibfunktionen |
| Netz-/Systemparameter | wirken erst nach Neustart; `POST /system/restart` nur in S1 ohne Fahrzeug (sonst 409); widersprüchliche gespeicherte Adresse -> Start mit DHCP und Warnung | Adresswechsel im Betrieb würde laufende Verbindungen (evcc) kappen; lieber erreichbar als gar kein Netz |
| Konsole (SOLL-SH-19) | `POST /system/shell` mit einer Zeile als Text, Antwort Text; läuft im HTTP-Server-Thread, der so lange nichts anderes beantwortet; Ausgabe höchstens 2 KB im vorhandenen Antwortpuffer (2 KB statt 1,5 KB), länger -> gekürzt mit `[Ausgabe gekürzt]`; `param list [Anfang]` filtert, weil die ganze Liste etwa 5 KB hat. Kommandos direkt auf der obersten Ebene ohne Vorsatz (Nutzer 2026-10-29); Namen mit Bindestrich (`factory-reset`) über ein eigenes Makro, weil `SHELL_CMD_ARG_REGISTER` den Namen als Bezeichner verwendet. Eigenes Backend statt Zephyrs Dummy-Backend (dieses hat einen eigenen Ausgabepuffer). Der Shell-Thread entsteht trotzdem und wartet nur (Stack 1 KB). Ohne Historie, Tab, VT100, Farben, Shell-Log-Backend. In der Weboberfläche unter System nur in der Expertenansicht, Ausgabefeld ab dem ersten Kommando mindestens 18 Zeilen hoch (bis 70 % der Fensterhöhe), Verlauf mit Pfeiltasten nur in der Seite; Tab und Vorschläge zum Antippen (SOLL-SH-23), Kommandobaum einmal je Seitenaufruf, Parameternamen erst bei Bedarf. Verworfen: Zephyrs WebSocket-Shell-Backend (interaktiv mit Live-Log, aber je Sitzung ein Shell-Thread mit Log-Puffer, schwerer als Telnet) | bestätigt (Nutzer 2026-10-29) |
| Telnet nur in der Simulation | `CONFIG_SHELL_BACKEND_TELNET` nur in `boards/native_sim_native_64.conf` (Port 2323, ohne Anmeldung) mit Historie und Tab; dort bedienen Tests und Nutzer das Hardwaremodell (`sim`). Auf der Steuerung kein Telnet (Nutzer 2026-10-28) | Tests brauchen den Zugang auch im Werkszustand |

### Ereignisse und Ereignisprotokoll

| Punkt | Umsetzung | Grund |
| --- | --- | --- |
| Ereignisformat (SOLL-ERR-10) | WebSocket-Topic `evse/event`, je Ereignis ein Rahmen, Payload `{"seq", "t_ms", "type", ...}`: `state` (`from`/`to` = S0..S10), `error` (`set`/`cleared` als Namen wie `/evse/errors`), `lock` (`lock_state` 1/3/5, nur Endzustände), `contactor` (`on`, Schütz-Soll), `boot` (`reason`, `detail`, bei Ausnahme `pc`, `fault`; SOLL-ERR-12); `seq` fortlaufend ab 1 je Start, Lücke = verloren (Ringpuffer 16); kein Nachsenden beim Verbinden; jedes Ereignis zusätzlich als Logzeile `Ereignis {...}` | Spezifikation nennt kein Format; evcc ignoriert unbekannte Topics |
| Protokolleintrag (SOLL-ERR-11) | JSON `{"seq", "t_ms", "boot", "wall_ms"?, "kind", ...}`, Antwort `{"boot": <laufender Start>, "entries": [...]}`; `kind` = `auth_fail` mit `addr` (IPv4 als Text, `0.0.0.0` unbekannt) und `count`, `event` mit der Payload von `evse/event` oder `cleared` mit `addr`; `t_ms` = ms seit dem Start `boot`, `wall_ms` nur mit bekannter Uhrzeit; beim ersten Zeitabgleich erhalten die Einträge des laufenden Starts sie nachträglich (Nutzer 2026-10-27), Einträge früherer Starts ohne Uhrzeit zeigt die Oberfläche als "unbekannte Zeit"; kein Freitext, Benutzername wird nicht aufgezeichnet | maschinenlesbar wie die übrige API; ohne Nachtragen fehlte nach jedem Neustart die Uhrzeit der ersten Sekunden (Start, Entriegelung, S0 -> S1) |
| Fehlversuche | jede mitgesendete, aber abgelehnte Anmeldung (falsches Passwort, unbekannter Benutzer, fehlerhafte Kopfzeile), auch beim WebSocket-Aufbau; nicht: fehlende Anmeldung, veraltete Nonce, während der Sperre abgewiesene Anfragen. Direkt aufeinanderfolgende Fehlversuche derselben Adresse zählen im jüngsten Eintrag weiter (`count`, `t_ms` = letzter Versuch) | Durchprobieren soll die Ereignisse nicht aus dem Puffer drängen |
| Puffer | 48 Einträge im Backup-SRAM (3,5 von 4 KB, entlastet den RAM um 1,8 KB); Fehlversuche und Ereignisse teilen sich den Puffer; ältester Eintrag fällt heraus, Lücke in `seq` zeigt Verlust; `seq` und Startnummer laufen über Neustarts weiter. Beim Start übernommen, wenn Kennung, Version und Nummern stimmen, sonst neu (Stromausfall). Fehlversuche verschiedener Starts werden nicht zusammengefasst. Simulation: Inhalt per Umgebungsvariable über den Neustart (execv), nicht als Datei, damit Beenden wie ein Stromausfall wirkt; bestätigt (Nutzer 2026-10-27) | Nutzer 2026-10-26 (Ereignishistorie); Backup-SRAM nutzen weder Bootloader noch Originalfirmware (keine Zugriffe im Code) |
| Auslöser des Resets | BKP18 = `"WD"` + Detail + Zusatz, BKP17 = PC bei Ausnahme; beim Start gelesen und gelöscht; `reset_detail` in `/system/info`, Startereignis `boot` | SOLL-RT-14 |
| Abruf | `GET /system/log` mit Digest, im Werkszugang 403; liefert alle vorhandenen Einträge, älteste zuerst, in Teilen (kein Abschneiden); der Abruf selbst wird nicht protokolliert | SOLL-API-07 |
| Löschen (SOLL-ERR-13) | `POST /system/log/clear`, im Werkszugang 403; erster neuer Eintrag `{"kind":"cleared","addr"}`, Nummern laufen weiter; Formatversion 2 (beim Update von Version 1 beginnt das Ereignisprotokoll einmal neu); die Weboberfläche blendet live empfangene Ereignisse von vor dem Löschen aus, bestätigt (Nutzer 2026-10-27) | Löschen soll nachvollziehbar bleiben: wer das Passwort kennt, kann seine Fehlversuche nicht spurlos entfernen |

### Bedienung und System

| Punkt | Umsetzung | Grund |
| --- | --- | --- |
| Neustart | nur geordnet: `evse_request_shutdown` (wirkt wie fehlende Verfügbarkeit -> S7 mit 5-s-Frist -> S10), warten bis Schütz aus, höchstens 15 s, dann sicherer Zustand und Reset; gilt für Shell, HTTP und Werksreset. `kernel reboot` ist entfernt | SOLL-RT-22, SOLL-SH-20 |
| Versionsnummer | Hauptversion.Nebenversion ohne Patch aus der Datei `VERSION`; `0.x`, solange dreiphasiges Laden nicht auf der Hardware nachgewiesen ist, danach `1.0` (Nutzer 2026-11-14; einphasiges Laden ist mit Stufe D nachgewiesen; erste öffentliche Version `0.2`, 2026-11-15; `0.3` am 2026-12-17); Zwischenstände `0.4-dev`. Veröffentlichung zusätzlich als GitHub-Release mit dem Paket aus `scripts/release-package.sh`. Veröffentlichung = Git-Tag `v0.x` auf dem Commit, danach `VERSION` auf die nächste `-dev`. Build = Commit (`git describe --exclude=*`, bei Änderungen `-dirty`). Kennung im Abbild `WALLFREE-IMAGE:0.1+<commit>`; `/system/info`: `firmware` = Version, `build` = Build; Log, Shell und Home Assistant zeigen `0.1+<commit>`. Weboberfläche: "Wallfree 0.1", darunter klein "Build <commit>"; Vorprüfung des Updates "Wallfree 0.1 (Build <commit>)", ältere Abbilder ohne Version "Wallfree (Build <commit>)". `scripts/build-image.sh`: `wallfree-f207-0.3.bin` nur bei sauberem Stand mit Tag `v0.3` auf HEAD, sonst `wallfree-f207-<version>-<commit>[-dirty].bin` (bis 0.2 ohne `f207`; der Zusatz nennt die Ausführung, Nutzer 2026-12-16); beim Aufräumen bleiben die 3 neuesten, veröffentlichte immer (aus dem Tag nachgebaut bitgleich, `v0.1` geprüft) | Nutzer 2026-10-27; ausgeschriebener Name statt "WF"; "Build" statt "Bau", weil im Deutschen geläufiger; ein Dateiname gehört so immer zu genau einem Stand |
| Texte in JSON und MQTT | UTF-8 mit Umlauten (Hilfetexte, Fehlermeldungen, Rücksetzbedingungen, Home-Assistant-Namen); nicht auf ASCII umgestellt (Nutzer 2026-10-27) | so getestet und für Endkunden lesbar; Umschreiben (ae/oe/ue) hätte die gekürzte Home-Assistant-Vorlage nicht verhindert (gleiche Bytezahl), die Ursache war die stille Kürzung |
| Abbild ungültig (SOLL-BOOT-35) | ERR-INTERNAL beim Start (Klasse P, kein Laden, löscht sich nur durch Neustart mit gültigem Abbild), Logmeldung, `image.ok = false`; CRC mit `nvm_crc32` (bitweise, etwa 150 ms beim Start, vor dem IWDG von Wallfree) bestätigt (Nutzer 2026-10-26) | SOLL-BOOT-35 |
| Update-Übergabe | wie der Neustart geordnet (Ladeende, höchstens 15 s), dann BKP10..15 und Reset statt BKP19-Reset allein; IP/Maske der aktuellen Adresse, ohne Adresse 0 (Bootloader: 192.168.0.8); eine zweite Anforderung während Neustart/Update -> 409 bzw. Meldung, bestätigt (Nutzer 2026-10-26) | SOLL-BOOT-30/31 |
| Ausführung STM32F437 | Zweites Board-Ziel `ev_cc_ac1/stm32f437xx` statt eines eigenen Boards; das Regelziel heißt seither `ev_cc_ac1/stm32f207xx` (Zephyr verlangt bei zwei SoCs den Zusatz). `scripts/build-image.sh --f437` baut nach `build/ev_cc_ac1_f437` und legt `wallfree-f437-<version>[-<commit>].bin` ab; das Aufräumen behandelt beide Ausführungen getrennt. Kennung der Ausführung im Abbild (`WALLFREE-SOC:stm32f207` bzw. `stm32f437`, `sysinfo.c`, vom Bauskript geprüft), `GET /system/info` meldet sie als `soc`. Weboberfläche und `update.sh` lehnen ein Wallfree-Abbild für den anderen Prozessor ab; ältere Abbilder ohne Kennung gelten als STM32F207; fremde Abbilder und `--upload-only` (ohne Anmeldung) prüfen sie nicht, der Bootloader selbst auch nicht (Nutzer 2026-12-16) | ein Code, eine Pinbeschreibung (`ev_cc_ac1_common.dtsi`); Abweichungen der Platine sind nicht bekannt |
| Update in der Weboberfläche | Vorprüfung: höchstens 320 KB (Sektor 4..6), Start-SP wie die Bootloader-Prüfung, Reset-Vektor ungerade in `0x08010000..0x0806FFFF`, Kennung `WALLFREE-IMAGE:` mit Version. Wer antwortet, zeigt `GET /system/info` ohne eigene Auswertung des Bootloader-Textes: JSON = Wallfree (auch 401), sonst HTML = Bootloader. Fristen: bis 60 s auf den Bootloader, Upload 30 s (wie der Bootloader), bis 180 s auf Wallfree; die Antwort des Bootloaders auf den Upload wird nicht ausgewertet (er startet 1 s danach neu). Erfolg = `update_result.ok`, `image.ok` und `image.crc` gleich dem Anhang der Datei; eine Datei mit Wallfree-Kennung ohne gültigen Anhang wird abgelehnt. Ab der Übergabe bis Wallfree zurück stellt die Seite keine Anfragen außer denen des Ablaufs (auch kein WebSocket). Fremdes Abbild: nach dem Upload Ende ohne Ergebnis; bestätigt (Nutzer 2026-10-26) | SOLL-BOOT-32/35 |
| Log vor Neustart | Meldung, dann 200 ms für den Log-Thread, dann Reset (bei Fristablauf Schütz sofort per Register aus); kein `LOG_PANIC` in Thread-Neustartpfaden; Meldungen der Überwachung können verloren gehen (Grund steht in BKP19) | `LOG_PANIC` kann mit einem Shell-Log-Backend die Systemworkqueue blockieren (Fallstricke) |
| Quittieren | `errors clear` / `POST /evse/errors/ack` quittiert nur ERR-CONTACTOR (F14); die Ausgabe nennt für alle anderen die Rücksetzbedingung | SOLL-ERR-03 |
| Selbsttest auf Anforderung | `selftest` nur in S1, CP A, Schütz aus | SOLL-SH-07 |
| Fehlerhistorie | 32 Ereignisse im RAM (Zeit, neu, gelöscht, Zustand), geht beim Neustart verloren; HTTP gibt so viele aus, wie in 1,5 KB passen (`truncated`) | SOLL-ERR-01 |
| IWDG | startet zu Beginn von `main` (250 ms); bis zum Schutzthread bedient ihn `main`, auch während des Wartens auf den Reset-Taster | SOLL-BOOT-03, SOLL-RT-12 |
| Reset-Taster beim Start | gehalten: Power-LED 1 Hz; ab 5 s 5 Hz, Loslassen jetzt -> Übergabe an den Bootloader ohne Adresse (dieser nimmt 192.168.0.8/24); 10 s gehalten -> Werksreset, danach LED an bis zum Loslassen. Mit der Reset-Verzögerung des Testgeräts (etwa 5 s) also Bootloader nach etwa 10..15 s Halten, Werksreset nach etwa 15 s. Simulation: `--reset-button=<ms>` wirkt nur beim Programmstart | SOLL-BOOT-20/22; Notweg zum Aufspielen ohne Weboberfläche (ersetzt Telnet als Notzugang); bestätigt (Nutzer 2026-10-29) |
| Resetgrund | BKP19 = `0x5746xxxx` vor Software-Resets; Gründe `supervision_limit`, `fault`, `user_restart`, `factory_reset`, `interface_hang` bzw. aus RCC_CSR; Merker `power_loss` (F45) setzt der Automatenthread bei ERR-SUPPLY ohne `supply_ok` und löscht ihn bei Rückkehr der Versorgung; gilt bei NRST, POR oder BOR | SOLL-RT-14 |
| Thread-Prioritäten | Schutzthread 0, Automatenthread 2, Ethernet-RX 4, Netz-RX/TX, TCP-Arbeit und System-Workqueue 5, WebSocket 11, Speicher 12, HTTP-Server, net_mgmt, Shell, Log, Zähler, MQTT 14; alle preemptiv (`CONFIG_NET_TC_THREAD_PREEMPTIVE`, Ethernet-RX dadurch preemptiv, in Zephyr als experimentell markiert), bestätigt (Nutzer 2026-10-26) | SOLL-RT-07; mit Zephyrs Vorgabe (kooperativ) ließ Netzlast den Automatenthread warten (Fallstricke) |
| Schnittstellen-Überwachung | Speicher-, WebSocket-Thread, System-Workqueue (Lebenszeichen, 10 s); HTTP-Server: jeder Aufruf der Anwendung (Anfrage, Datei, Konsole, WebSocket-Aufbau) meldet Beginn und Ende, länger als 10 s -> Meldung, Neustart nur in S1/S9/S10 mit Schütz aus (`interface_hang`, Detail `http_server`). Hänger im Zephyr-Code außerhalb dieser Aufrufe bleiben unerkannt | SOLL-RT-11; bestätigt (Nutzer 2026-10-29) |
| Abgleich Prozessortemperatur | `mcu_temp_offset` (3032, 0,1 Grad, -450..450, Werk 0, sofort wirksam; die Weboberfläche zeigt und nimmt Grad mit Komma oder Punkt und rechnet beim Speichern um, Nutzer 2026-10-29), gespeichert als 4 Byte im Zweierkomplement (einziger Systemwert mit Vorzeichen); `/system/info` meldet `mcu_temp_dc` mit Abgleich. Eingabe auf der Seite System nur in der Expertenansicht (Karte "Prozessortemperatur"), Eingabefeld ohne Zifferntastatur, weil die am Handy oft kein Minus hat; bestätigt (Nutzer 2026-10-28) | SOLL-API-35; Einstellung wird einmal gebraucht, gehört nicht zu Netzwerk, MQTT oder Zähler |
| Netzwerk-LED | PC2 aktiv Low, treibt die grüne LED an der Netzwerkbuchse (Testgerät 2026-10-27: blinkt ohne Kabel mit 1 Hz, mit Verbindung Dauerlicht; die gelbe (PHY, Link) ist ohne Kabel aus); "verbunden" = Link (Carrier) und bevorzugte IPv4-Adresse; Takt aus der Systemworkqueue (hängt diese, steht die LED) | SOLL-LED-06 |

### Weboberfläche

| Punkt | Umsetzung | Grund |
| --- | --- | --- |
| Anmeldung | Oberfläche hinter Digest wie die API (Anmeldedialog des Browsers); im Werkszugang nur die Zugangsdaten-Seite; nach der Änderung fragt der Browser neu | SOLL-API-07 |
| Anmeldung verloren | Abfragen der geladenen Seite (`Sec-Fetch-Mode` nicht `navigate`) erhalten bei fehlender oder falscher Anmeldung 401 **ohne** Challenge, bei veralteter Nonce weiter mit `stale=true` (der Browser meldet sich ohne Dialog neu an); Anfragen ohne die Kopfzeile (evcc, curl) unverändert. Die Seite stellt nach 401 oder 429 alle Abfragen und den WebSocket ein und zeigt „Bitte neu anmelden“ (Hinweis auf Neustart, Firmware-Update, Werksreset) mit „Neu anmelden“ (lädt die Seite neu, ein Dialog); bei 429 mit Restzeit der Sperre | Mit Challenge öffnete der Browser für jede Hintergrundabfrage seinen Dialog, nach Abbrechen sofort wieder und während der Eingabe neu (Abbruch der Abfrage nach 10 s); jeder Versuch mit falschen Daten verlängerte die Sperre. Auslöser am dritten Gerät: Update mit Werkseinstellungen bei offenem Tab (Nutzer 2026-12-16) |
| Bezeichnungen | Parameter erscheinen mit ihrem Hilfetext, der interne Name (wie in API und Shell) nur als Tooltip; Auswahllisten zeigen den Hilfetext bis zum Doppelpunkt; ohne Verweise auf Entscheidungsnummern | Nutzer 2026-10-21: interne Namen und F-Nummern stören in der Oberfläche |
| Zugangsdaten ändern | Benutzerfeld mit dem aktuellen Benutzer vorbelegt (`GET /credentials` liefert `user`); Hinweis: ohne HTTPS mitlesbar, bei der Anmeldung geht nur ein Prüfwert über das Netz, beim Ändern das neue Passwort lesbar | Nutzer 2026-10-21 |
| Live-Daten | WebSocket `/ws`; weist der Server ihn ab (Browser schickte keine Anmeldung, 401), Abfrage alle 2 s und alle 30 s ein neuer WebSocket-Versuch; nach einer längeren Verbindung neuer Versuch nach 3 s. Chrome sendet die Digest-Anmeldung beim WebSocket-Aufbau mit; andere Browser ungeprüft | |
| Verbindungsanzeige | Punkt am Logo (gruen/rot/orange, Text beim Zeigen), bei "getrennt" und während des Updates eine Hinweisleiste in der Kopfzeile (Nutzer 2026-10-27, Variante A von vier Entwürfen); "verbunden", sobald eine Nachricht oder Abfrage ankommt; 5 s ohne Daten "getrennt": `main.offline` grau, Klicks gesperrt; ein offener, aber stummer WebSocket (Kabel gezogen) wird dann verworfen. Grundlage ist das Lebenszeichen `evse/state` alle 2 s (SOLL-API-06). Abfragen der Live-Daten mit 4 s Zeitlimit. Periodische Nachlader (Parameter, Fehler) zeigen Verbindungsfehler nicht selbst an. Art der Verbindung (WebSocket/Abfrage) nur als Tooltip | Nutzer 2026-10-21: "Abfrage" war nicht greifbar und blieb bei getrennter Steuerung stehen |
| Verbindungsplätze | alle Abfragen eines Tabs nacheinander (eine Warteschlange, Zeitlimit 10 s je Anfrage), damit der Browser nur eine HTTP-Verbindung öffnet; ein verborgener Tab (`document.hidden`) schließt seinen WebSocket und fragt nichts ab, sichtbar sofort neu verbinden und nachladen; bestätigt (Nutzer 2026-10-28). Auf dem Server schließt Zephyr ruhende Verbindungen nach 5 s (`HTTP_SERVER_CLIENT_INACTIVITY_TIMEOUT`, Vorgabe 10 s), bestätigt (Nutzer 2026-10-28) | Die Steuerung hat 4 HTTP-Plätze (`HTTP_SERVER_MAX_CLIENTS`), jede Verbindung hält ihren bis zum Ablauf der Frist. Die Karten von Status luden parallel, der Browser öffnete dafür 6 Verbindungen (Browser-Durchlauf); gedrosselte Hintergrund-Tabs wachen im Minutentakt zugleich auf. Mit 10 s wies das Testgerät neue Verbindungen trotzdem selten kurz ab (Prüfungen auf dem Testgerät), vermutlich wegen einer vorab geöffneten, unbenutzten Verbindung von Chrome. 5 s ist ein gängiger Wert, den andere Server ab Werk nutzen (Apache 2.4 `KeepAliveTimeout`, lighttpd, Node.js `keepAliveTimeout`); kürzer bringt wenig, weil der Browser nach einer Pause ohnehin neu verbindet. Der WebSocket belegt keinen HTTP-Platz (Zephyr gibt ihn nach dem Upgrade frei) |
| Expertenansicht | ab Werk einfache Ansicht: Status nur Verlauf, Fehler, Ereignisprotokoll; Einstellungen ohne Reiter "Laden". Kästchen "Expertenansicht" auf der Seite System schaltet Ladestrom-Tabelle, CP-Oszilloskop, Zählerrohwerte, Ladelogik und "Laden" zu. Gespeichert im `localStorage` des Browsers (`wallfree.expert`), ohne ihn einfach; nur Anzeige, API unverändert | Nutzer 2026-10-27: für Menschen, die sich nicht mit den Parametern beschäftigen wollen; im Browser, weil es eine Anzeigevorliebe ist (kein Flash-Schreibzugriff, kein Einfluss auf das Laden) |
| Lizenzhinweis | Karte "Lizenz" unter System: Apache-2.0, ohne Gewährleistung, Link auf `/lizenzen.txt` (`web/lizenzen.txt`, gzip etwa 1,8 KB): Liste der Fremdsoftware im Abbild mit Lizenz, Volltexte MIT (Preact) und BSD-3-Clause (ST); Apache- und picolibc-Text nur als Verweis (Flash). Urheberzeile "Copyright 2026 Sebastian Balling" (Nutzer 2026-10-27) | MIT und BSD verlangen den Hinweis bei Weitergabe des Binärs; Nutzer 2026-10-27 |
| Favicon | Blitz weiß auf Türkis (#009670, abgerundetes Quadrat), SVG als `data:`-URL in `index.html` (etwa 200 Byte) | Nutzer 2026-10-22 (Variante 2 von 5); keine eigene Datei im Flash, keine Anfrage an die Steuerung, keine vergebliche Anfrage nach `/favicon.ico` |
| Kopf | Blitz-Symbol (wie Favicon, Inline-SVG, Farbe `--logo-free`, etwa 200 Byte) vor der Wortmarke (Nutzer 2026-10-24); Wortmarke des Nutzers als Text statt SVG, ohne Hintergrund (Farbe der Kopfzeile); "Wall" in der Textfarbe, "free" türkisgrün #009670 hell (Kontrast 3,8:1) bzw. #1fd1a0 dunkel; fett kursiv, eng; Link zur Übersicht | Nutzer 2026-10-21: Farben ans Design angepasst; das Original-Grün #00b88a war auf Weiß zu blass (2,6:1); Türkis bleibt vom Statusgrün unterscheidbar; Text skaliert mit dem Kopf und kostet keinen Flash |
| Gliederung | Leiste oben mit Übersicht, Status (bis 2026-10-27 "Auswertung", davor "Insights"), Einstellungen, System. Status: Verlauf, Verbindungen (Netzwerk, Uhrzeit, MQTT, Zähler, Prozessortemperatur; nacheinander abgefragt, alle 10 s), Fehler, Ereignisprotokoll, in der Expertenansicht Ladestrom, CP-Oszilloskop, Zähler, Ladelogik. Einstellungen nur mit Parametern, nach dem Speichern Verweis auf Status → Verbindungen; Uhrzeit nicht mehr unter System (Nutzer 2026-10-27: Zustand gehört nicht in die Einstellungen, Verlauf ganz oben); Kopf auf Inhaltsbreite (960 px wie die Karten), Reiter direkt neben dem Logo, gewählter Reiter mit Unterstrich in der Akzentfarbe statt Rahmen (Nutzer 2026-11-12, Entwurf 1 von drei: das Menü am rechten Rand wirkte vom Inhalt getrennt, der Rahmen wie ein Knopf); auf dem Handy volle Breite unter dem Titel. Einstellungen mit Unterseiten als Reiter. Adresse `#/<bereich>/<unterseite>`, unbekannt = Übersicht bzw. Laden. Netzwerk: `net_*`; MQTT: `mqtt_*`; Modbus: `modbus_enable`; Zähler: `meter_*`. Nach dem Speichern von Werten, die erst nach einem Neustart wirken, steht der Hinweis mit "Jetzt neu starten" auf der Seite | Nutzer 2026-10-21 (F31) |
| Verlauf | je 10 min Mittelwert der Wirkleistung (W, nur gültige Zählerwerte; Einspeisung = 0; ohne Zähler `null`), Mittelwert des erlaubten Stroms (Tastgrad, 0,25 A) und Zustand als ODER (angesteckt, lädt, Fehler); 288 Zeilen = 48 h, 4 Byte je Zeile; Intervalle ab Start der Steuerung, Intervalle ohne Abtastung als leere Zeilen. `GET /evse/history` in Teilen; `age_ms` und das laufende Intervall stehen am Ende, damit sie zu den Zeilen passen. Anzeige: je Größe ein Diagramm mit eigener Achse (Leistung nur mit Zähler), Stufen je Intervall, Zustandsband darunter, Fenster mindestens 6 h, Werte nur beim Zeigen/Tippen als Hinweis an der Kurve (nächstgelegenes Intervall, damit auch schmale treffbar sind), keine feste Ablesezeile (Nutzer 2026-10-21: zu viel), neu geladen jede Minute | Nutzer 2026-10-21: Leistung, erlaubter Strom, Zustand, 10 min, 48 h; Darstellung mit zwei Diagrammen vorerst beibehalten (Alternative: mit Zähler nur Leistung, ohne nur Strom; eine Linie "mögliche Leistung" scheidet aus, weil die Phasenzahl des Fahrzeugs unbekannt ist); Mittel statt Momentanwert, damit kurze Spitzen nicht verzerren; zwei Diagramme statt zweier y-Achsen |
| Statusleiste (Übersicht) | eine Leiste statt der Kacheln Zustand, Fahrzeug darf, Fehler, Zähler: Punkt (grau kein Fahrzeug, blau wartet/bereit, grün lädt, rot Fehler) und Zustand; daneben nur Zusätze, die er nicht schon sagt (fehlende Freigabe, Lüftung D, Verriegelung außer "entriegelt"); bei Fehler rot mit Ursache und Verweis auf Status (bei Fehlerstrom fragt die Seite sofort und alle 10 s `/evse/errors` ab und zeigt bei RCM-TRIP allein "Schutzpfad ausgelöst", weil die WARP-Schnittstelle beides als Fehlerstrom meldet); mit Zähler rechts Leistung und Zählerstand, Zählerstörung als Hinweis. Entfallen: erlaubter Strom (steht im Ring), Schütz (folgt aus dem Zustand), CP-Zustand A..E (doppelt zum Zustand), "Kein Fehler", leere Zählerkachel | Nutzer 2026-11-12, Entwurf V1 von drei: die Kacheln wiederholten sich gegenseitig und den Ring |
| Ladestrom-Anzeige (Übersicht) | Ring über 270 Grad von 0 bis zum Maximum (Drehschalter bzw. abgesenkt); blau "Erlaubt" (Strom des Tastgrads), grüner Innenring "Messwert" (Zähler, höchste Phase, nur wenn > 0), orange Marke für Kabel/Eingang, wenn kleiner als das Maximum; Kreis = Vorgabe (rot bei 0, am Ende, wenn über dem Maximum). Mitte: Messwert, ohne Zähler der erlaubte Strom; darunter Leistung und "erlaubt". Darunter eine Zeile, was begrenzt ("begrenzt durch Kabel (20 A)", "Laden gesperrt", 5-%-Modus); sie entfällt, wenn die Vorgabe selbst begrenzt oder 0 ist (steht dann im Stepper). Keine Legende mehr (erklärt die Anleitung) | Nutzer 2026-10-21, aufgeräumt 2026-11-12; Begriffe Erlaubt/Vorgabe/Messwert, weil "Freigabe" schon die Ladeerlaubnis (EN, Schnittstelle) bezeichnet |
| Vorgabe setzen | unter dem Ring: Stepper − / Vorgabe / + (1-A-Schritte zwischen 6 A und dem Maximum, „aus“ bei 0; − geht nie auf aus; angezeigt wird höchstens das Maximum, der Startwert 80 A = keine Einschränkung erscheint also als Drehschalterwert, Nutzer 2026-11-14; API und die Tabelle unter Status zeigen den gespeicherten Wert), darunter die Auswahl „Aus \| 6 \| 10 \| 16 \| 32 A“: „Aus“ (Vorgabe 0) vorn mit Ein/Aus-Symbol, roter Schrift und breiter Trennlinie, gewählt rot hinterlegt; Werte über dem Maximum entfallen; darunter der Hinweis, dass ein Energiemanagement die Vorgabe überschreiben kann; alles wirkt sofort; nicht am Ring ziehbar | Nutzer 2026-10-21: am Ring ziehen ist auf dem Handy fummelig; 2026-11-12 Entwurf A von drei (vorher sieben gleiche Tasten in einer Reihe); 2026-11-14 Schalter „Laden“ ersetzt durch das Feld „Aus“ (Entwurf B+D von vier): Zustand und Wert an einer Stelle |
| Ladestrom (Status) | Tabelle Vorgabe, Maximum Drehschalter, Kabel, "Stromgrenze über Digitaleingang" (Grenze `input`, Funktionscodes 8..15; "Eingang" allein war unverständlich; in der Zeile "begrenzt durch ..." kurz "Digitaleingang"), Erlaubt, Messwert; wirkende Grenze orange mit "begrenzt"; keine Balken | Nutzer 2026-10-21 |
| Zähleranzeige | Karte "Zähler" in der Übersicht immer, ohne Zähler leer (Nutzer 2026-10-21: Anordnung bleibt gleich); mit Zähler Leistung in kW, Zählerstand in kWh, Zustand; ungültige Werte als "–"/"ungültig"; Status: Tabelle aller Messwerte, Fehlerzähler; Einstellungen: `meter_type` und `meter_framing` als Auswahlliste | SOLL-MTR-32; Nutzer 2026-10-23 bestätigt |
| Ereignisse | Übersicht: letzte 8 Ereignisse; Status: ganzes Ereignisprotokoll mit Fehlversuchen und Taste "Protokoll löschen". Vorgeschichte aus `GET /system/log` beim Öffnen, danach live über `evse/event` (ohne WebSocket alle 5 s neu); Uhrzeit = Startzeitpunkt + `t_ms` (Hinweis unter dem Protokoll: "Uhrzeiten auf wenige Sekunden genau"); Startzeitpunkt = Browserzeit zur Mitte der Anfrage - `uptime_ms` aus `/system/info`, bei jedem Abruf neu (mindestens jede Minute), damit ein lange offener Tab nicht mit dem Gang des Quarzes auseinanderläuft. Verlauf entsprechend: `age_ms` gilt zum Abrufzeitpunkt. Genauigkeit: Netzlaufzeit (ms) plus Quarzabweichung mal Alter des Eintrags (bei 20–50 ppm nach 48 h etwa 3–9 s) | keine Uhrzeit auf der Steuerung (F32) |

### Energiezähler

| Punkt | Umsetzung | Grund |
| --- | --- | --- |
| Werte intern | ganze Zahlen in Tausendsteln der WARP-Einheit (mV, mA, mW, mHz, Wh), JSON mit 3 Nachkommastellen | keine Gleitkommazahlen außerhalb der Dekodierung |
| Float32 der Eastron-Zähler | ganzzahlig aus Mantisse und Exponent dekodiert, gerundet | `float` -> `int64` zieht auf dem Cortex-M3 die Double-Routinen nach (3,5 KB, Fallstricke) |
| Zyklus | 1 s von Beginn zu Beginn, im Zustand `error` 10 s; Ruhepause 50 ms vor jeder Anfrage, nach einem Timeout zusätzlich 500 ms; je Block 3 Versuche, auch nach einer Ausnahmeantwort | SOLL-MTR-10/11 (Nutzer 2026-10-21) |
| Parameter | bei den Systemparametern (`/system/config`, `sys set`), Kennungen 3016..3019, wirken nach Neustart; Werkszustand `meter_type` = 0 | SOLL-MTR-01/02 |
| Ereignis | Typ `meter` mit `status` (`off`, `connecting`, `ok`, `error`), bei gesunkenem Zählerstand zusätzlich `energy_decreased`: true | SOLL-MTR-13/14 |
| Ungültige Werte an evcc | `null` wie WARP; evcc 0.317.2 macht daraus 0: bei ausgefallenem Zähler zeigt evcc während des Ladens 0 W und 0 A, der Zählerstand bleibt auf dem letzten Wert | Nutzer 2026-10-23 bestätigt: WARP-konform; die 0 lässt evcc bei der Überschussregelung eher herunterregeln (Fehler zur sicheren Seite), während ein Weitersenden alter Werte den Ausfall verbergen und zu hohen Überschuss vortäuschen könnte; ein Abmelden des Zählers wirkt nicht, weil evcc `/info/features` nur beim Verbinden liest |
| UART4 ohne Zähler | der UART-Treiber richtet UART4 beim Start ein; ohne Zähler wird nie gesendet, PC12 bleibt Low | Zephyr initialisiert Devicetree-Geräte immer; ohne Sendefreigabe wirkt nichts auf den Bus |

### Uhrzeit

| Punkt | Umsetzung | Grund |
| --- | --- | --- |
| Parameter | `ntp_enable` (3028, Werk an), `ntp_server` (3029, Werk leer), beide sofort wirksam | Nutzer 2026-10-26 |
| Fehlschlag | Logzeile (Warnung) je Versuch, kein Ereignis, keine Fehlerklasse; Uhrzeit bleibt beim letzten Erfolg, bestätigt (Nutzer 2026-10-27) | SOLL-TIME-01 |
| Auflösung | `dns_get_addr_info` statt `getaddrinfo` (das braucht Heap, `k_calloc`); IPv4-Literal ohne DNS; feste Adresse: Gateway als DNS-Server | System-Heap nur 512 B |
| Kosten | +11,3 KB Flash, +6,4 KB RAM (Stack 2 KB, DNS-Kontext, Sockets; `ZVFS_OPEN_MAX` 18) | |
| RTC (SOLL-TIME-04) | Registerzugriff in `hw_stm32.c`, kein Zephyr-RTC-Treiber: Takt, Vorteiler und Kalenderstart gehören dem Bootloader (LSE-Bypass), Backup-Register bleiben unberührt. Gültig: `INITS` gesetzt, LSE bereit, RTCSEL = LSE, Zeit in 2025..2099. Jeder Abgleich stellt die RTC; UTC, ohne Sekundenbruchteile (der F2 hat kein SSR), die übernommene Zeit also bis 1 s zu früh. `/system/info`: `server` leer, `synced_ms` null. Web: "aus der internen Uhr, noch nicht abgeglichen". Register von `RTC_DR`: Jahr Bit 23..16, Tag Bit 5..0 (`wf_rtc_from_regs`, Fallstrick: einmal vertauscht). Auf dem Testgerät über Neustart und Update geprüft (`23f3260`) | Nutzer 2026-10-30; Protokolleinträge nach Absturz oder Update sofort mit Uhrzeit, auch ohne Netz |
| Simulation | `pool.ntp.org` nicht auflösbar (kein DNS-Server); Test gegen eigenen SNTP-Server auf 127.0.0.1 (T7Zeit) | |

### MQTT

| Punkt | Umsetzung | Grund |
| --- | --- | --- |
| Zeiten | Takt 100 ms; Keepalive 60 s; CONNACK-Frist 10 s; Neuverbindung nach 1 s, verdoppelt bis 60 s | wie der WebSocket-Takt; Keepalive ist der Zephyr-Default; 60 s Höchstwartezeit begrenzt die Last bei dauerhaft fehlendem Broker |
| toter Broker | Zephyr wertet unbeantwortete PINGREQ nicht aus: Die Anwendung trennt, wenn ein PINGREQ eine Keepalive-Spanne lang offen ist; Erkennung also 60..120 s nach der letzten Nachricht (Testgerät: 121 s). Zephyr pingt nur in Sendepausen; bei Dauerversand (Zählerwerte jede Sekunde) meldet erst das Senden den Ausfall (Testgerät: 230 s bei eingefrorenem Broker) | Testgerät mit und ohne Zähler gemessen |
| Änderungserkennung | FNV-1a-Prüfsumme der Nutzdaten statt einer Kopie je Topic | spart RAM; eine Kollision (2^-32 je Änderung) verschiebt eine Meldung bis zur nächsten Änderung |
| Neukonfiguration | nur wenn sich ein `mqtt_*`-Wert ändert: `online` = `false`, DISCONNECT, sofort neu verbinden | ein geordnetes DISCONNECT löst den Last Will nicht aus |
| Neustart der Steuerung | kein `online` = `false` vorab; der Broker meldet den Last Will nach 1,5 x Keepalive (bis 90 s) | der Neustart beendet die Verbindung ohne TCP-Abbau |
| Anmeldung am Broker | Client-ID = Hostname; Passwort nur zusammen mit einem Benutzer | MQTT 3.1.1 erlaubt kein Passwort ohne Benutzername. Zwei Steuerungen mit gleichem Hostname würden sich am Broker gegenseitig trennen |
| Präfix | leer = `wallfree/<MAC-Ende>` (in der Simulation ohne MAC `wallfree/000000`) | wie WARP `warp2/<uid>` |
| Retain bei Befehlen | eine mit Retain veröffentlichte Nachricht kommt bei bestehendem Abo ohne Retain-Kennung an (MQTT-3.3.1-9) und wird angenommen; ignoriert wird die gespeicherte Kopie, die der Broker beim Abonnieren ausliefert | genau dieser Fall würde nach jedem Neustart einen alten Sollwert setzen (SOLL-MQTT-22) |
| Ereignisse | vor dem Verbinden entstandene werden verworfen | SOLL-MQTT-11 |
| Broker-Adresse | Prüfung wie Gateway, zusätzlich 127.x erlaubt | PC-Simulation mit Broker auf demselben Rechner; auf der Steuerung schlägt die Verbindung nur fehl |
| Home-Assistant-Erkennung | Konfigurationen aus [ha.c](../lib/api/ha.c) beim Verbinden (nach `online`), Abkürzungen (`stat_t`, `val_tpl`, `~` = Präfix), Knoten `wallfree_<MAC-Ende>` (Simulation ohne MAC: `000000`); Nutzdatenpuffer 640 B (größte Konfiguration mit 64 Zeichen Präfix passt); Ladestrom-Zahlenfeld 0 bis Maximum des Drehschalters (ungültige Stellung: 80 A), 1..5 A lehnt die Steuerung ab (Meldung im MQTT-Status); wie WARP (dort fest 0..32 A), bestätigt (Nutzer 2026-10-27) | SOLL-MQTT-40..42; +2,3 KB Flash |
| Broker per Name | `mqtt_broker` Text (Kennung 3031) statt IPv4 (3021); alter Wert wird beim Laden übernommen, solange 3031 fehlt; Auflösung über [resolve.c](../app/src/resolve.c) wie der Zeitserver; Simulation ohne DNS nur Adressen | Nutzer 2026-10-27 (DNS jetzt vorhanden) |

### Einrichtungsassistent

Festlegungen zu SOLL-SETUP-* (F42), alle bestätigt (Nutzer 2026-12-13):

| Punkt | Umsetzung | Grund |
| --- | --- | --- |
| Merker | Systemparameter `setup_done` (Kennung 3034), sofort wirksam | gehört zur Steuerung, nicht zum Browser: gilt für jeden Browser und ohne Weboberfläche |
| Sperre | eigener Merker der Ladelogik (`rt.setup_block`, Eingang `pause_setup` der Stromvorgabe), nur von der Anwendung gesetzt; nicht in der Parametertabelle | die Pause-Anforderung 468 schreiben evcc, MQTT und Modbus; über sie ließe sich die Sperre aufheben |
| Freigabe | `setup_done` 0 -> 1 hebt die Sperre nach dem Speichern auf, außerhalb der Sperre der Systemparameter | die Sperre der Ladelogik nie unter der Sperre der Systemparameter nehmen (Reihenfolge wie die anderen Threads) |
| Update | fehlt `setup_done` im Speicher und gibt es eigene Zugangsdaten, wird beim Start `setup_done` = 1 gespeichert | ein Update über die Weboberfläche setzt eigene Zugangsdaten voraus; ohne sie kommt die Steuerung von der Originalfirmware |
| Werksreset | löscht `setup_done` mit allen Einstellungen; der Assistent kommt wieder | danach gelten Werkseinstellungen (z. B. LD 3), wie nach dem Umrüsten |
| Übernahme über HTTP | `GET /system/original` liefert die Vorschau (ohne Sperre der Ladelogik, auch während des Ladens); `POST /system/original` übernimmt alles wie Shell `import-original`, nur im sicheren Zustand (Löschen von Sektor 7 möglich) | der Assistent zeigt erst, was übernommen würde |
| Teilweise Übernahme | Der Assistent zeigt alle Felder nach SOLL-NVM-10 und das Netzwerk (Adresse, Maske, Gateway) je in einer Zeile mit Häkchen; abweichende, im Bereich liegende Werte sind vorausgewählt, Werte außerhalb des Bereichs nicht wählbar. Er schreibt die gewählten Werte über `POST /evse/params` und `POST /system/config`, mit denselben Prüfungen wie unter Einstellungen, daher auch mit angestecktem Fahrzeug | Anwender sollen sehen, was übernommen wird, und Teile auslassen können (Nutzer 2026-12-15); keine Änderung an der Firmware nötig |
| Meldungen | Wechsel des Schritts löscht die Meldung des vorigen Schritts | sonst stand z. B. „Modbus TCP eingeschaltet“ noch auf den folgenden Seiten |
| Gelesene Hinweise | Systemparameter `setup_read` (Kennung 3035), sofort wirksam; Werksreset löscht ihn, `setup_done` = 0 lässt ihn stehen | gilt für jeden Browser wie `setup_done`; hebt die Sperre nicht auf, das tut nur „Einrichtung abschließen“ |

### Modbus TCP

Festlegungen zu SOLL-MB-* (F41), alle bestätigt (Nutzer 2026-12-13):

| Punkt | Umsetzung | Grund |
| --- | --- | --- |
| Unit-ID | jede wird beantwortet, die Antwort trägt die angefragte | das Original nutzt 255; evcc und Hausautomationen senden je nach Vorlage 1 oder 255, ein Gateway gibt es nicht |
| Schreibrechte | wie im Original Steuerwerte und Einstellungen; Konfiguration über `evse_param_set` mit denselben Grenzen wie HTTP und `storage_save_param`; Netzwerk über `netcfg_modbus_write` (Prüfung wie HTTP, eine fc-16-Anfrage als Ganzes, wirkt nach Neustart); nicht Neustart, Update, Werksreset, Drehschalter, DIP | Nutzer: wie Original, mit Warnung beim Einschalten; Werksreset gäbe die Anmeldedaten frei, Schalter würden die Grenzen der Installation aufheben (SOLL-MB-22, [ABW]) |
| Ausfallreaktion | keine; Freigabe und Sollstrom bleiben nach Verbindungsabbruch | wie Original; ein Zeitgeber würde Pausen der Energiemanager als Ausfall werten |
| Verbindungen | höchstens 2, die dritte wird sofort geschlossen; 120 s ohne Anfrage trennt | jede Verbindung kostet einen Netz-Kontext (672 B); evcc und eine Hausautomation reichen; ohne Trennen blieben verlorene Verbindungen belegt |
| Netz-Kontexte | `NET_MAX_CONN`/`NET_MAX_CONTEXTS` 12 -> 14, `ZVFS_OPEN_MAX` 18 -> 20 | Port und eine Verbindung zusätzlich, ohne den Spielraum für HTTP, WebSocket und MQTT zu verkleinern |
| Sollstrom 528 und Freigabe 400 | kein eigener Slot, beide schreiben `external` (SOLL-MB-21); der Modbus-Stand wird bei jeder Anfrage mit dem Slot abgeglichen | ein eigener Slot würde HTTP und Modbus gegeneinander begrenzen statt „letzter Schreiber gewinnt“ |
| Energie des Ladevorgangs (132, 3376) | Zählerstand beim Anstecken (CP verlässt A) als Bezug, 0 ohne Fahrzeug | die Ladelogik kennt keine Energie; das Original zählt ebenfalls ab dem Anstecken |
| Register 100 | C ohne erlaubten Strom als B, wie `iec61851_state` (F36) | evcc `wallbe` liest 100 als Ladezustand; sonst dieselbe An/Aus-Schleife wie bei WARP vor F36 |
| Werte ohne Gegenstück | Register 110..141 ohne Zählerwert, Leistungsfaktoren, Blindleistung, OCPP-, RFID-, Summer-Felder: 0 | wie unbekannte Adressen im Original |

## Parameterspeicher

Format in [nvm.h](../include/wallfree/nvm/nvm.h). Eintrag = Kopf (Kennung, Länge, CRC-8) +
Daten + CRC-32; ein Wert mit 4 Byte belegt 12 Byte. Bereichskopf: Kennung direkt nach dem
Löschen, Abschluss (Version) zuletzt; ohne die frühe Kennung sähe jedes nach dem Löschen
unterbrochene Verdichten wie ein Erststart aus. Getestetes Verhalten bei Stromausfall:

| Ausfall während | Ergebnis beim nächsten Start |
| --- | --- |
| Anhängen (jedes Byte) | alter oder neuer Wert, nie ein Mischwert; zerstörter Kopf -> Rest gesperrt bis zum Verdichten, Werte davor bleiben |
| Löschen beim Verdichten | Bereich ungültig -> Werkseinstellungen, Meldung |
| Schreiben beim Verdichten | Bereich ungültig (Kennung ohne Abschluss) -> Werkseinstellungen, Meldung; keine Teilergebnisse |
| genau zwischen Löschende und erstem Byte | wie Erststart: Werkseinstellungen **ohne** Meldung (einziges unerkanntes Fenster) |
| erstes Schreiben auf leeren Bereich (Kopf ohne Abschluss) | "ungültig" gemeldet, obwohl nichts verloren ist |

## Ressourcen

Stand 2026-12-13 (mit Modbus TCP und Einrichtungsassistent), `-Os`, Assert-Texte ohne Ausdruck und Meldung, System-Heap 512 B, Shell nur über die Konsole, Log-Ring 2 KB, 14 Netz-Kontexte: **305 044 B Flash** (93,1 % von 320 KB), **123 900 B RAM** (94,5 %).
Reserven und Einsparmöglichkeiten: [Architektur](architektur.md#5-speicherbudget).

| Anteil (gemessen beim Hinzufügen) | Flash | RAM |
| --- | --- | --- |
| HTTP-/WebSocket-API (HTTP-Server 13,5 KB, WebSocket 2,6 KB, PSA-SHA-1 5,9 KB) | 37,8 KB | 22 KB (davon 4 Client-Kontexte 9,7 KB) |
| Weboberfläche (gzip, erster Stand; heute rund 38 KB, in den Zeilen darunter anteilig enthalten) | 12 KB | – |
| Parameterspeicher | 8,2 KB | 5,1 KB |
| Shell-Kommandos, Resetgrund, Fehlerhistorie | 6 KB | – |
| Konsole statt Telnet-Shell (ohne Telnet, interaktive Funktionen, Shell-Log-Backend und Zephyr-Zusatzkommandos, mit eigenem Backend und Konsolenseite) | -24 KB | -2 KB |
| Log-Ring (`log`) | 2,4 KB | 2,1 KB |
| Vervollständigung in der Konsole (Kommandobaum, Weboberfläche) | 1,5 KB | – |
| Netz-/Systemparameter, Bremse | 5,7 KB | – |
| Ereignisse, Netzwerk-LED, Ereignisprotokoll, `/evse/limits`, Ereignisanzeige | 5,1 KB | 3,9 KB |
| Ladelogik `lib/evse` (Code und Konstanten inkl. Parametertabelle mit Hilfetexten) | 15,7 KB | – |
| MQTT: Zephyr-Bibliothek (3.1.1, TCP) 4,2 KB, Thread und Anbindung, Parameter (8 Werte mit Hilfetext), `/mqtt/state`, Shell, Weboberfläche | 9,1 KB | 5,1 KB (Stack 2 KB, Puffer 0,9 KB, Client, Status, Konfigurationskopien) |
| Verlauf (Ringpuffer 1,2 KB) und Gliederung der Weboberfläche in Bereiche (gzip +2,9 KB) | 5,3 KB | 1,5 KB |
| Modbus TCP: Protokollmodul, Server-Thread, Parameter, Shell, Weboberfläche; 2 zusätzliche Netz-Kontexte (1,9 KB RAM); Schreiben von Einstellungen 1 KB | 5,7 KB | 4,4 KB (Stack 1,5 KB, Empfangspuffer 2 x 260 B, Antwortpuffer) |
| Einrichtungsassistent: Weboberfläche (gzip, Schalterbild, Hinweise, Leuchtring) 7,2 KB, `/system/original`, Sperre, `setup_done` 1 KB | 8,2 KB | 0,1 KB |
| Energiezähler: UART-Treiber 2,1 KB, Zephyr-Modbus 2,7 KB, Interrupttabelle 1 KB, Zählermodul 1,4 KB, JSON/API/Shell/Parameter 2,9 KB, Weboberfläche 1,4 KB, Rest (Treiberanteile) | 15,2 KB | 3,9 KB (Stack 1,3 KB, Modbus-Kontext 1 KB, Zählerzustand, WebSocket-Rahmen) |

Reserve rund **22 KB Flash und 7 KB RAM**. Der RAM ist bis auf die Stacks statisch belegt
(kein Wachstum zur Laufzeit); Stacks haben MPU-Schutz (Überlauf -> Fault -> sicherer Zustand),
ihre Auslastung auf dem Testgerät steht in der Tabelle unten (`threads`). Weitere
Einsparungen in der [Architektur](architektur.md#5-speicherbudget).

**Grenze 320 KB:** Die Anwendung darf höchstens Sektor 4..6 belegen, mehr löscht der
Bootloader nicht. Sektor 7 (128 KB, davon wenige hundert Byte Parameter) käme nur für Daten in
Frage, die Wallfree selbst schreibt (z. B. die Weboberfläche), mit eigenem Aktualisierungsweg
und Verdichten; Sektor 3 (16 KB) nur bei Verzicht auf die Originalparameter (Rückweg, Import).
Weitere Hebel: `app.js` minifizieren (gzip 26,7 KB, Ersparnis nicht gemessen); Netzstack und HTTP
(~120 KB) sind nötig.
Beim RAM (Heap umgesetzt, Nutzer 2026-10-21):

| Kandidat | Ersparnis | Befund |
| --- | --- | --- |
| **umgesetzt:** System-Heap (`CONFIG_HEAP_MEM_POOL_SIZE`) 16 KB -> 512 B | 15,9 KB | einziger Verweis auf `k_malloc` ist `websocket_send_msg` beim Maskieren, das nur die Client-Seite tut (Server: `is_client = 0`); Bau mit Heap 0 scheitert nur an diesem Verweis. Die 512 B halten ihn auflösbar und fangen einen unerwarteten kleinen Nutzer ab. Kommt eine Zephyr-Funktion mit Heap-Bedarf hinzu (z. B. DNS, `HEAP_MEM_POOL_ADD_SIZE_*`), erneut prüfen |
| Thread-Stacks | je nach Messung | Mit Konsole (Testgerät, `6a6d3d5`, 4 min, MQTT an, Konsolenkommandos `threads/log/status`): `http_server_tid` 1808/4096, `shell_web` 248/1024, `mqtt` 1400/2048, `timesync` 1312/2048, `ws_push` 1096/2048, `rx_q` 920/1792, `sysworkq` 552/1024, `logging` 424/2048, `IRQ` 296/2048; keiner über 68 %. Frühere Messungen mit der Telnet-Shell: Testgerät (`87b9bef`, 2 h, mit Parameter speichern, Verriegeln, API, ohne Browser/evcc/MQTT): knapp `shell_telnet` 1720/2048, `sysworkq` 800/1024; reichlich `logging` 208/2048, `mqtt` 584/2048 (MQTT aus), `IRQ` 320/2048, `evse_logic` 648/2048, `evse_prot` 192/1024. Unter Last (`a8311ae`, 30 min Browser-Last, 2 WebSockets, MQTT an): `http_server_tid` 2120/4096, `mqtt` 1120/2048, `shell_telnet` 1688/2048, `sysworkq` 800/1024, `ws_push` 1096/2048, `rx_q` 912/1536, die übrigen unverändert; kein Stack über 82 %. Die Simulation (64 Bit) ist nicht aussagekräftig |
| `NET_MAX_CONN`/`NET_MAX_CONTEXTS` | – | **erhöht 10 -> 12** (Nutzer 2026-10-26): im Lasttest 8..9 von 10 belegt (Browser, 2 WebSockets, Abfrager, Telnet, 2 Listener), dazu MQTT und TIME_WAIT; 672 B je TCP-Verbindung |
| Ethernet-DMA-Puffer (2 x 6 KB) | – | Anzahl fest im HAL-Treiber (4 + 4) |

## Annahmen der Hardwareschicht

Bestätigt auf dem Testgerät: Pinbelegung und Pegel der Eingänge, Ausgänge, LEDs, DIP/Drehschalter,
Reset-Taster und CP-Messung; PHY-Takt und -Reset (Netz läuft); IWDG-Umprogrammierung und
Löschen von Sektor 7 im Betrieb (Verdichten gelaufen); RTC-Backup-Register ohne RTC-Takt
(Resetgrund, Update-Ergebnis); Freigabe ruhender HTTP-Verbindungen nach 5 s (Lasttest).

PE2 High = Schütz ein und RCM "High = ausgelöst" (Inversion zum Bender-Ausgang), beides aus der
Originalfirmware, sind in Stufe C bestätigt (Schütz schaltet, DC-Prüfstrom löst aus). Die
Sendepegel des Zählerbusses an A/B werden nicht gemessen (Nutzer 2026-10-30): Adapter und echter
Zähler lesen jede Anfrage fehlerfrei, und der Zähler sitzt in der Box an kurzer Leitung.
Noch offen:

- Reaktionszeit RCM-Flanke -> PE2 Low über den Zephyr-GPIO-Callback allein: Ziel <= 1 ms
  (SOLL-PROT-05). Gemessen ist nur die Kette Fehlerstrom -> Relais offen mit 2,5..3 ms (Stufe
  C4c), die Sensor, Hardwarepfad und Relaisabfall einschließt.
- Fehlerstrom im AC-Zweig (30 mA) und dreiphasiges Laden.

## Fallstricke

Gefunden beim Testen; gelten für Zephyr 4.4.2 und sind bei Updates erneut zu prüfen.

| Fallstrick | Folge | Maßnahme |
| --- | --- | --- |
| Update per SWD mit Löschen von Sektor 7 (drittes Gerät 2026-12-14..16) | Sektor 7 hält die Einstellungen; wer beim Aufspielen per SWD Sektor 4..7 löscht, setzt die Steuerung auf Werkseinstellungen zurück (Werkszugang, Assistent, Modbus aus) | Für ein Update per SWD nur Sektor 4..6 löschen (Anwendung höchstens 320 KB, beim Bauen geprüft); Sektor 7 nur beim ersten Aufspielen oder für einen Werksreset |
| Schutzmerker ohne Fehler der Ladelogik (Testgerät 2026-11-13, `39e39de`, Prüfstecker mit Schütz) | Interrupt auf einer RCM-Leitung setzte den Merker, die Ladelogik sah keinen Pegel und blieb in S6; der Merker löste sich nur bei Schütz-Soll aus: Oberfläche „Lädt“, PE2, Relais und Schütz aus (per SWD gelesen: `protect_latch` 1, ODR Bit 2 = 0, wallbe2 `analysis/box-t/protect-latch-2026-11-13.log`). Ursache: Schaltspitzen beim Schalten des Schützes, vor allem auf SWITCH_1 (PE3): mit `ce14d18` am Prüfstecker je Einschalten 0, 2 oder 4 verworfene Interrupts, nach etwa 6 min 60 auf SWITCH_1, 1 auf ERR_OUT, keiner über 100 µs; das Original fragt nur alle ~25 ms ab und ist dafür unempfindlich | F35: Störfilter (Interrupt 100 µs, zyklisch zwei Messungen), ERR-RCM-TRIP statt stillem Hängen, Diagnosezähler in `status` |
| ADC-Referenz der Steuerung ist nicht 3,3 V, sondern 2,495 V (Faktor der Originalfirmware; auf dem Testgerät über VREFINT bestätigt: `adc_vref_mv` 2493..2494, `3899732`) | MCU-Temperatur mit 3,3 V gerechnet: 132 statt etwa 32 Grad (Testgerät) | Spannungen aus ADC-Werten mit 2,495 V rechnen; die übrigen Kanäle nutzen ohnehin die Skalierung des Originals |
| `CONFIG_ZVFS_EVENTFD_MAX` = 1 (der Socket-Service belegt den einzigen Platz) | HTTP-Server startet nie; Meldung nur mit `CONFIG_NET_LOG` sichtbar | Wert 2 |
| `CONFIG_WEBSOCKET_MAX_CONTEXTS` zu klein | weitere WebSocket-Clients werden vor dem Anwendungs-Callback abgewiesen | 3 (SOLL-API-07 verlangt >= 2), gleich `WS_MAX`; ein vierter bekommt schon in der Vorprüfung 503 |
| Zeitverlust des SysTick-Zeitgebers (Zephyr 4.4.2, `cortex_m_systick.c`, tickless): Jedes Neuprogrammieren (`sys_clock_set_timeout`, etwa 1800-mal je Sekunde) verlor die Takte zwischen dem Lesen von `VAL` in `elapsed()` und dem zweiten Lesen sowie zwischen dem Lesen und dem Löschen (`VAL = 0`) | Laufzeit und Uhrzeit liefen etwa 516 ppm zu langsam gegenüber dem CPU-Takt (rund 45 s am Tag, Prüfstecker Befund 6) | Zephyr-Patch `0003`: Schnappschuss aus `elapsed()` weiterverwenden; Lesen, LOAD schreiben und Löschen als feste Befehlsfolge (3 Takte), verlorene Takte bei jedem Aufruf gutschreiben (in 1/256 Takt), Menge beim Start gegen `DWT_CYCCNT` gemessen. Am Testgerät per SWD (Zephyr-Zählung gegen `DWT_CYCCNT`, ohne Anhalten): vorher −516 ppm, mit erster Hälfte −88 ppm, mit gemessenem Ausgleich (3,0 Takte, bei zwei Starts gleich) +0,9 ppm; gegen die PC-Uhr −52,7 ppm (= Quarz, −53 ppm) |
| Bootloader schließt die Verbindung nach dem Upload nicht: Antwort HTTP/1.0 200 ohne Länge, danach Start der Firmware ohne FIN (Testgerät, Mitschnitt in wallbe2) | Wer bis zum Ende der Antwort liest (curl, `fetch().text()`), wartet bis zur eigenen Zeitgrenze; die Prüfung der Upload-Antwort in `208a7f7` hielt das für einen Abbruch (am Testgerät jedes Mal „Upload nicht bestätigt“, Update trotzdem gelungen) | `update.sh` wertet nur aus, was ankam (Rückgabewert von curl egal); die Weboberfläche liest, bis `</html>` da ist oder 3 s nichts kommt. Der Ersatz-Bootloader der Simulation hält die Verbindung ebenso offen |
| Paketleck beim Schließen eines Sockets (Zephyr 4.4.2, auch `main`): `zsock_close_ctx` läuft unter der Sperre des Deskriptors; ein RX-Thread, der die Prüfung auf einen Empfänger schon hinter sich hat, wartet in `zsock_received_cb` auf diese Sperre und stellt das Paket danach in die Warteschlange des freigegebenen Kontexts | jedes Zusammentreffen kostet ein RX-Paket für immer; sind alle 14 weg, empfängt die Steuerung nichts mehr (kein Ping, kein ARP, Kabel ziehen hilft nicht), die Ladelogik läuft weiter (Prüfstecker, Befund 2). Ausgelöst von evcc, das auf den Close-Rahmen des Servers sofort antwortet, mit etwa 130 Verbindungen/s | Zephyr-Patch `0002`; Nachweis am Testgerät mit `net-load.py wsreject`, RX-Belegung per SWD (`rx_pkts.info.num_used`) |
| Zufallsquelle von `native_sim` ohne `--seed-random` mit fester Saat (0x5678) | gleiches Nonce-Geheimnis bei jedem Start: alte Nonces blieben gültig, die Simulation zeigte die evcc-Schleife nach einem Neustart nicht (Prüfstecker, Befund 1) | `scripts/sim-run.sh` und die Ende-zu-Ende-Tests starten mit `--seed-random`; `test_13a` prüft 401 `stale=true` nach dem Neustart |
| Netz-Threads in Zephyr standardmäßig kooperativ (`NET_TC_THREAD_COOPERATIVE`): RX/TX, TCP-Arbeit, Ethernet-RX, HTTP-Server, net_mgmt; die System-Workqueue ebenfalls (-1) | laufen vor jedem preemptiven Thread und werden nicht unterbrochen; auf dem Testgerät (`477bb1b`, 4 parallele HTTP-Abfrager) wartete der Automatenthread > 50 ms -> `supervision_limit`, mehrere Neustarts in 2 min, je Start ein Lauf des Verriegelungsmotors | alle preemptiv unter dem Automatenthread (Festlegung Thread-Prioritäten); Lasttest `scripts/net-load.py` |
| Kein Log-Backend (Testgerät 2026-10-28, erster Bau ohne Telnet) | Zephyrs Log-Thread prüft beim Start, dass es mindestens ein Backend gibt (`log_core.c`); ohne schlägt die Assertion fehl, Neustart, Startschleife vor `main` (LED dunkel, kein Netz, auch der Taster-Notweg greift nicht). Telnet war unbemerkt das einzige Backend; die Simulation hat ihr eigenes auf der Konsole und fiel nicht auf. Wiederhergestellt per SWD mit dem vorigen Abbild; Ursache aus dem Startereignis (Fehler 4, PC in `assert_post_action`) und Nachbau in der Simulation | Log-Ring als Backend (SOLL-SH-22); E2E `T9WieSteuerung` startet einen Bau ohne Konsolen-Log und Telnet |
| `LOG_PANIC()` auf der Systemworkqueue | schaltete das Telnet-Log-Backend synchron; dieses bricht seine Sende-Arbeit mit `k_work_cancel_delayable_sync()` auf derselben Workqueue ab -> Selbstblockade, sobald ein Telnet-Client verbunden war; erst die Überwachung setzte zurück (falscher Resetgrund). Das Backend der Steuerung ist jetzt der Log-Ring (ohne Arbeit auf der Workqueue) | kein `LOG_PANIC` in Thread-Pfaden, auch wenn wieder ein Shell-Log-Backend hinzukommt |
| Abbau von WebSockets über `zsock_poll` auf dem WebSocket-Deskriptor | geschlossene Verbindungen blieben belegt (in der Simulation sicher) | `websocket_recv_msg` mit 2 ms Timeout je Client und Zyklus (auf der Steuerung höchstens 6 ms je 100 ms) |
| Start über den Bootloader mit laufendem SysTick | Der Bootloader springt mit eingeschaltetem SysTick in die Anwendung (er bedient damit Watchdog und LED), mit einer Priorität, die die Sperre über BASEPRI beim Start nicht erfasst. `CONFIG_INIT_ARCH_HW_AT_BOOT` setzt nur NVIC-Freigaben zurück, nicht SysTick. Ein Tick während des Nullens von `.bss` ruft über halb gelöschte Zeitgeberlisten Adresse 0 auf (UsageFault `ILLEGAL_EPSR`, Fehler 35, PC 0), Neustart, Startschleife vor `main` (keine LED, Link im 3-s-Takt, Taster-Notweg wirkungslos, kein Watchdog-Reset, also auch kein Notbetrieb des Bootloaders). Ob ein Tick trifft, hängt von Lage und Größe von `.bss` ab: 0.2 lief, der erste F207-Stand von 0.3-dev nicht (zweites Gerät 2026-12-17, per SWD mit Haltepunkt im Fehlerbehandler belegt; Rückweg: Sektor 4 per SWD löschen, Bootloader nimmt dann unter 192.168.0.8 jedes Abbild an) | `soc_reset_hook` (`CONFIG_SOC_RESET_HOOK`, `hw_stm32.c`) hält SysTick an und löscht einen anstehenden Tick, bevor `.bss` genullt wird; der Fehlerbehandler legt Grund und PC in BKP17/18 ab |
| Erster Lauf mit Netz auf dem Testgerät (2026-10-24) | Drehschalter richtig gelesen (Stellung 4, 16 A). DIP nach dem Einschalten mit F1 als 239 gelesen (D8 an), nach Software-Neustart zweimal 111 (wie Originalfirmware; Pinpegel per SWD bestätigen 111: PA11 High). Mit D8 fehlte die Verfügbarkeit (XR nicht beschaltet) -> S10. Vermutung: PA11 (nur interner Pull-up) beim Einschalten kurz Low. Die grüne LED an der Buchse ist PC2 (Festlegung Netzwerk-LED) | Nutzer bestätigt D8 aus. Abhilfe: Schalter erst 20 ms nach der Pin-Einrichtung lesen, dann alle 10 ms bis 3 gleiche Lesungen (höchstens 30), IWDG dabei bedient; vermutlich lädt der interne Pull-up eine Filterkapazität (Hypothese) |
| Kaltstart des Testgeräts mit `2b29b8b` (2026-10-24) | nach F1-Einschalten DIP 111, Drehschalter 4, S1 bereit, CP A mit +11,9 V (cp_pos 11918 mV), RCM-Selbsttest bestanden, keine Fehler; Ladeerlaubnis 0 (D7 an, EN nicht beschaltet). Schütz und Aktoren abgeklemmt | Ruhebetrieb auf der Steuerung bestätigt |
| `FLASH_SR`-Fehlerbits beim Start (Testgerät 2026-10-24) | Beim Start steht in `FLASH_SR` `0xc0`: PGSERR und PGPERR. Laut PM0059 (2.8.4, 2.6) ist der Resetwert 0; PGSERR setzt die Hardware bei einem Schreibzugriff auf das Flash, ohne dass PG gesetzt ist, PGPERR, wenn die Zugriffsbreite nicht zu PSIZE passt (Voreinstellung x8). `0xc0` bedeutet also: Nach dem Reset hat Code mit einem Halbwort- oder Wortzugriff auf eine Flash-Adresse geschrieben, auch über den Spiegel ab `0x00000000` (z. B. Nullzeiger, RM0033 2.4). Die Bits haben sonst keine Wirkung. Der Zephyr-STM32-Treiber prüft sie vor jedem Schreiben, meldet ein schon gesetztes Bit einmal als `-EIO` und löscht es dabei: Ohne Gegenmaßnahme scheiterte die erste Speicherung nach jedem Start (`NVM_E_IO`), der Bereich wurde als beschädigt markiert und unnötig verdichtet (Sektor 7 gelöscht). Herkunft (Debugger, Testgerät 2026-10-26): Bootloader. Nach dem Reset ist `FLASH_SR` 0, am Sprung des Bootloaders in die Anwendung (`0x08008258`) schon `0xc0` bei gesperrtem Flash (`FLASH_CR` `0x80000000`), am Reset-Handler von Wallfree unverändert ([wallbe2 Bootloader](../../wallbe2/docs/bootloader.md#startablauf-bootloader-box-t-firmware-081)). Die Stelle im Bootloader ist nicht weiter eingegrenzt (ohne Wirkung, siehe Maßnahme) | `storage_init` löscht die Bits vor dem Einhängen (`hw_flash_take_errors`); `nvm` zeigt sie (beim Start und vor den Treibern). Seit `87b9bef` gelingt die erste Speicherung sofort |
| Zephyr-Treiber KSZ8081, Reg. 0x1F Bit 7 | Treiber setzt Bit 7 nur bei `interface-type = "rmii"` (Logik des RNA); beim RND wählt Bit 7 = 1 den 25-MHz-Modus mit REF_CLK-Ausgang. Mit `"rmii-25MHz"` lieferte der PHY keinen REF_CLK: MAC nicht gestartet (MACCR im Resetwert, DMAOMR FTF hängt), Netz-LED blinkt, MDIO funktionierte (BMSR `0x7849`) | für den RND `"rmii"` eintragen (Testgerät 2026-10-24, SWD-Lesebefund) |
| Start über den Original-Bootloader (Testgerät, [wallbe2/docs/bootloader.md](../../wallbe2/docs/bootloader.md#startablauf-bootloader-box-t-firmware-081)) | springt nach `0x08010000`, wenn das erste Wort ein SRAM-Stack-Pointer ist, sonst keine Prüfung; IWDG läuft dann schon (etwa 33 s, LSI-abhängig 22..62 s), PRIMASK = 1, PLL eingestellt; zählt IWDG-Resets in BKP16 und geht nach dem 5. in den Update-Betrieb | Wallfree bei `0x08010000` mit Bootloader möglich; Zephyr gibt PRIMASK beim Start des Hauptthreads frei und schaltet vor der PLL-Konfiguration auf HSI; Wallfree übernimmt den IWDG früh (SOLL-BOOT-03) und löscht die Reset-Flags; BKP10..16 bleiben unberührt |
| Simulation: stdout blockgepuffert, wenn das Log in eine Datei geht | Meldungen erscheinen Kilobytes später; sah wie ein Log-Stillstand nach Telnet-Abbruch aus (kein Befund für die Steuerung) | stdout zeilengepuffert |
| Simulation: Socket-Treiber NSOS ohne `shutdown` | ruhende HTTP-Verbindungen werden nie getrennt (auch nicht mit kürzerer `HTTP_SERVER_CLIENT_INACTIVITY_TIMEOUT`); ein offener Browser-Tab belegte alle 4 Plätze | in der Simulation 8 Plätze, 24 Deskriptoren; Fristen der HTTP-Plätze nur auf der Steuerung messen |
| Parallele `fetch`-Aufrufe im Browser | Chrome öffnet je gleichzeitiger Anfrage eine eigene Verbindung (bis 6 je Host), die Steuerung hat 4 Plätze | Warteschlange in `api()` (Festlegung Verbindungsplätze) |
| Simulation: Socket-Ersatz NSOS stürzt selten ab (SIGSEGV in `nsos_isr`, `sys_dlist_is_empty`), vor allem beim Broker-Neustart in T5Mqtt; etwa 1..2 von 12 Läufen, schon vor SNTP und Discovery | ein Ende-zu-Ende-Lauf scheitert gelegentlich mit "Connection refused" | nicht in Wallfree; Lauf wiederholen. DNS-Resolver in der Simulation aus (ohne DNS-Server nutzlos) |
| Simulation: Telnet-Backend (nur dort vorhanden) setzt kein `SO_REUSEADDR` | nach Neustart blockiert TIME_WAIT den Port | `bind` setzt es in der Simulation |
| `twister --coverage` | bricht in dieser Version ab | `scripts/run-tests.sh --coverage` ruft gcovr direkt |
| Zephyr-Modbus, Name der Schnittstelle | `modbus_iface_get_by_name` vergleicht mit dem Devicetree-Knotennamen in Kleinschreibung; mit `MODBUS0` scheiterte die Einrichtung, es wurde nichts gesendet, jede Anfrage zählte als `frame_errors`. Die Simulation baut diese Datei nicht mit | Name mit `DEVICE_DT_NAME` aus dem Devicetree holen |
| Umrechnung `float` -> `int64_t` auf dem Cortex-M3 (`__aeabi_f2lz`) | zieht die Double-Softfloat-Routinen nach (+3,5 KB Flash), ohne dass der Quelltext `double` enthält | Float32 der Zähler ganzzahlig dekodieren (`f32_scaled` in meter.c) |
| Zephyr-MQTT, Keepalive | `mqtt_live` sendet PINGREQ, wertet fehlende Antworten aber nicht aus; ein stumm verschwundener Broker bliebe "verbunden" | Anwendung prüft `unacked_ping` gegen `mqtt_keepalive_time_left` |
| Retain-Kennung beim Empfang | bei bestehendem Abo setzt der Broker sie nie (MQTT-3.3.1-9); ein Test mit `mosquitto_pub -r` zeigt das Ignorieren nicht | Test über eine Neuverbindung, die die gespeicherte Nachricht ausliefert |
| Optionsbytes per SWD schreiben, während Wallfree läuft (Testgerät 2026-11-09, BOR einschalten) | Das Programmieren löscht die Optionsbytes und schreibt sie neu; der Flash ist dabei belegt, die Firmware steht. Der IWDG von Wallfree (250 ms) lief ab und setzte zwischen Löschen und Schreiben zurück: Optionsbytes alle `0xFF`, also **RDP Stufe 1**. Die Firmware lief nach Aus/Ein normal, per SWD war der Flash gesperrt (Lockup, solange der Debugger verbunden ist). Rücknahme auf Stufe 0 löscht den ganzen Flash (14,8 s); vorher Sektor 0..6, OTP und Optionsbytes mit `flashread` gesichert (wallbe2 `analysis/box-t/rdp1-2026-11-09`), danach per ST-LINK zurückgeschrieben, Zugang und Einstellungen über die API wiederhergestellt | Optionsbytes nur bei angehaltenem Prozessor schreiben: `reset halt`, `DBGMCU_APB1_FZ` = `0x1800` (IWDG und WWDG im Halt eingefroren), dann OPTCR entsperren, schreiben, `OPTSTRT`, auf `BSY` = 0 warten. Vorher Flash und Optionsbytes sichern |
| Zephyr-Modbus, Stoppbits | im normkonformen Modus erzwingt Zephyr bei "keine Parität" 2 Stoppbits; die Eastron-Werkseinstellung 8N1 ginge nicht | `CONFIG_MODBUS_NONCOMPLIANT_SERIAL_MODE`, Stoppbits je Format setzen |

## Prüfungen auf der Steuerung

Geprüft an zwei Ladestationen wallbe Eco 2.0: einem Testgerät auf dem Tisch (Firmware 0.81 ab
Werk, Bootloader und Originalparameter unverändert, Prüfstecker als Fahrzeugnachbildung, Schütz
ohne Last) und einem fest installierten Gerät mit Fahrzeug. Steuerung über Shell/API von
Wallfree; unter Spannung wurde nur an den Klemmen gemessen, nie auf der Platine. Die Protokolle
mit Einzelwerten stehen im [Prüfprotokoll](pruefprotokoll.md).

| Bereich | Ergebnis |
| --- | --- |
| Start, Netz | Start über den Original-Bootloader (auch mit dem von ihm laufend übergebenen SysTick, [Fallstricke](#fallstricke)), Takt, Ethernet/PHY, DHCP, Geräte-MAC aus dem OTP; Update von 0.2 auf 0.3-dev mit erhaltenen Einstellungen |
| Ein- und Ausgänge, LEDs | EN, ML, XR, IN und LD je 12 V; ER/LR/VR/CR je 12 V an der Klemme; Power-, Error-, Ready- und Netzwerk-LED |
| Verriegelung | LD meldet bei wallbe mit einem Impuls von grob 60..100 ms während der Fahrt: Code 22 nötig, mit Code 3 schlägt das Verriegeln fehl |
| Prüfstecker: PP und CP | PP-Klassen 13/20/32/63 A, ungültiger Widerstand, Kabelabweisung; CP A..E mit den erwarteten Pegeln (B +8,95 V, C +6,05 V, negatives Plateau -11,5 V), PWM 26,6 % bei 16 A und 16,6 % bei 10 A, Diodenprüfung, Kurzschluss CP-PE |
| Prüfstecker: Laden mit Schütz | Schütz schaltet, Rückmeldung an CT folgt; Ladeende geordnet, Schütz 5,0 s nach dem Ende aus; das verwendete Schütz (Schneider iCT 25 A) zieht nach einer Pause unter etwa 3..4 s nicht wieder an, daher die Mindestpause von 5 s (F33) |
| Fehlerstrom (DC, etwa 9 mA durch den Wandler) | in Ruhe und beim Laden erkannt; Fehlerstrom bis Relais offen 2,5 / 3 / 2,5 ms (Sensor, Abschaltpfad und Relaisabfall zusammen); Rücksetzen erst nach bestandenem Selbsttest ohne Fahrzeug. Der AC-Zweig (30 mA) ist nicht geprüft |
| Störfilter des Schutzpfads | viele Schaltvorgänge mit Schütz ohne Fehlauslösung; Schaltspitzen bis unter 100 µs werden verworfen, ein echter Fehlerstrom nicht |
| Laden mit Fahrzeug | Nissan Leaf, einphasig 16 A, mit evcc: Laden, Strom ändern (16/10/6 A), Pause und Fortsetzen, Schlüsselschalter, Ladeende durch Fahrzeug und durch evcc, Netzausfall beim Laden, Update bei gestecktem Fahrzeug; mehrere Tage Dauerbetrieb ohne Neustart. Dreiphasiges Laden und die Verriegelung mit Fahrzeug sind nicht geprüft |
| Reset-Taster | Neustart, Notweg zum Bootloader (192.168.0.8) und Werksreset wie in [Bedienung und System](#bedienung-und-system) beschrieben |
| Parameterspeicher, Import | Speichern, Verdichten im Betrieb, Import der Originaleinstellungen (16 Werte der Ladelogik, Netzwerk) |
| Update | über die Weboberfläche in etwa 20 s, Erfolg nur bei passender Prüfsumme; Rückweg zur Originalfirmware und zurück, Einstellungen beider Firmwares bleiben. Jede fremde Abfrage während des Uploads bricht ihn im Bootloader ab ([Umrüsten](umruesten.md)) |
| Netzlast | 83 Anfragen/s, 3 WebSockets, 2300 Verbindungsabbrüche in 60 s, 30 min Dauerlast mit MQTT: kein Neustart; Verbindungsflut mit sofort geschlossenen WebSockets ohne Paketverlust (Zephyr-Patch `0002`) |
| MQTT | Mosquitto im LAN: Zustände, Befehle, Last Will, Neuverbindung nach Broker-Neustart, toter Broker nach 121 s erkannt (mit Zähler-Dauerversand nach 230 s); Broker per Name; Home-Assistant-Konfigurationen nur mit `mosquitto_sub` geprüft, nicht mit Home Assistant |
| evcc | 0.317.2 und 0.319.0 mit der Vorlage `tinkerforge-warp-ws`: Anmeldung, WebSocket, Laden starten und beenden, Strom ändern, Neustart der Steuerung ohne Verbindungsschleife |
| Energiezähler | Bus an Klemme A/B gegen eine Nachbildung (Eastron SDM72D-M V2, ABB B23) mit allen Fehlerarten; echter ABB B23 (19200 Bd; seine Klemmen A/B sind gegenüber der Steuerung vertauscht beschriftet), am zweiten Gerät unter Last mit evcc |
| Stromstufen | Leaf folgt Schritten von etwa 0,3 A ohne Rundung auf ganze Ampere, einzelne 60-mA-Schritte nicht erkennbar ([Prüfprotokoll](pruefprotokoll.md#2-laden-mit-fahrzeug-stufe-d-zweites-gerät)) |
| Uhrzeit | Abgleich per NTP, Uhrzeit aus der RTC nach Neustart und Update; Gang nach Zephyr-Patch `0003` nur noch der Quarz (-53 bzw. +21 ppm) |
| Stacks | keiner über 82 % ([Ressourcen](#ressourcen)) |
| Ausführung STM32F437 | Start mit F2-Bootloader, Netz (DHCP, Ping, HTTP); sonst nicht geprüft ([Prüfprotokoll](pruefprotokoll.md#3-ausführung-mit-stm32f437-drittes-gerät)) |

Bekannte Grenzen: Keep-Alive-Verbindungen belegen je einen der 4 HTTP-Plätze bis 5 s;
weitere werden abgewiesen. Stumme Verbindungen, die ständig nachkommen, blockieren die
Weboberfläche (Laden und Schutz unberührt). Ein Konsolenkommando hält den HTTP-Server an, bis es fertig
ist (die Kommandos sind kurz; `reboot` und `bootloader` kehren sofort zurück).

## Offen

- Dreiphasiges Laden, andere Fahrzeuge, Fehlerstrom im AC-Zweig (30 mA).
- Energiezähler unter Laststrom; Eastron-Zähler an der Steuerung (bisher nur Nachbildung).
- Erreichbarkeit unter Verbindungsflut: mit 12 Netzkontexten und 1,5 s TIME_WAIT werden neue
  HTTP-Verbindungen abgewiesen, solange die Flut anhält (etwa 1 s danach wieder erreichbar).
- Zephyr-Patches `0001`..`0003` bei Zephyr einreichen.
- Modbus TCP mit einer Hausautomation; Verriegeln über Coil 465 und Schreiben der Netzwerkregister.
- Einrichtungsassistent auf der Steuerung prüfen (Update von 0.2: gilt als eingerichtet; Übernahme aus Sektor 3).
- Ziel von PE1 (F15). Das Relais C3/C4 schaltet PE2 zusammen mit C1/C2.
