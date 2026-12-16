<p align="center">
<picture>
<source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/coolchip/wallfree/main/docs/bilder/wallfree-logo-dunkel.svg">
<img src="https://raw.githubusercontent.com/coolchip/wallfree/main/docs/bilder/wallfree-logo-hell.svg" alt="Wallfree" width="330">
</picture>
</p>

<p align="center"><b>Laden ohne Mauer.</b> Freie Firmware für die Ladesteuerung der wallbe Eco 2.0.</p>

Schön, dass du hier bist! Wallfree ist eine neue, offene Firmware für die Ladesteuerung
EV-CC-AC1-M3-CBC-RCM-ETH von Phoenix Contact, die zum Beispiel in der wallbe Eco 2.0 steckt. Sie
lädt dein Auto wie gewohnt, spricht direkt mit evcc und Home Assistant und hat eine aufgeräumte
Weboberfläche. Und wenn sie dir nicht gefällt, geht es jederzeit zurück zur Originalfirmware.
Vermutlich ebenfalls passend, aber **ungetestet:** wallbe Eco 2.0s, Compleo eco und E3/DC easy
connect (gleiche Ladesteuerung; Bootloader und Bestückung nicht geprüft).

> [!CAUTION]
> **Nutzung auf eigene Gefahr, ohne Haftung.** Wallfree ist ein privates Projekt und wird so
> bereitgestellt, wie es ist, ohne jede Gewährleistung (siehe Lizenz Apache-2.0, Abschnitte 7
> und 8). Ich übernehme keine Haftung für Schäden an Ladestation, Fahrzeug, Gebäude oder
> Personen, die beim Aufspielen oder Betrieb entstehen. Eine Ladesteuerung schaltet
> Netzspannung und überwacht Fehlerströme; Fehler in der Firmware können Menschen gefährden.
> Einbau und Prüfung gehören in die Hände einer Elektrofachkraft.

> [!WARNING]
> **Firmware nur hochladen, wenn alle anderen Zugriffe auf die Ladestation abgeschaltet sind.**
> Vorher evcc, Home Assistant, Node-RED, Monitoring und Skripte anhalten und alle anderen
> Browser-Tabs mit der Ladestation schließen. Während der Übertragung nimmt der Bootloader der
> Steuerung die Datei an, und jede fremde Anfrage bricht sie ab. Die bisherige Firmware ist dann
> schon gelöscht und die Steuerung wartet im Bootloader; wie man sie wieder herausholt, steht unter
> [Umrüsten, Rettungsweg](docs/umruesten.md#5-rettungsweg-steuerung-wartet-im-bootloader).

**Loslegen:** fertige Abbilder unter [Releases](https://github.com/coolchip/wallfree/releases),
Aufspielen und Rückweg Schritt für Schritt in [Umrüsten auf Wallfree und zurück](docs/umruesten.md),
was sich ändert in [Unterschiede zur Originalfirmware](docs/unterschiede-originalfirmware.md).
Alle Anleitungen für Anwender gibt es auch im [Wiki](https://github.com/coolchip/wallfree/wiki).

## Warum Wallfree?

Die wallbe Eco 2.0 ist eine solide Ladestation, und ihre Steuerung kann eigentlich alles, was
man zu Hause braucht. Die Firmware wird aber nicht mehr weiterentwickelt: Fehler bleiben, neue
Wünsche wie die Anbindung an evcc oder Home Assistant kommen nicht mehr dazu. Schade um gute
Hardware.

Wallfree setzt genau da an. Die Firmware ist von Grund auf neu geschrieben, verhält sich aber so
nah wie möglich am Original: DIP-Schalter, Drehschalter und Klemmen bedeuten dasselbe wie vorher,
eine umgerüstete Ladestation lädt also ohne Umbau weiter. Dazu kommen das, was im Alltag gefehlt
hat, und ein offener Quelltext, an dem jeder weiterbauen kann. Daher der Name: keine Mauer mehr
um die eigene Wallbox.

## Die zehn wichtigsten Vorteile

1. **Problemlos zurück zur Originalfirmware.** Der Rückweg läuft über dieselbe Weboberfläche,
   ohne Gehäuse öffnen und ohne Programmiergerät; die Einstellungen des Originals bleiben dabei
   erhalten. Nötig ist nur die Firmwaredatei des Herstellers
   ([Umrüsten](docs/umruesten.md#3-zurück-zur-originalfirmware)).
2. **Umrüsten ohne Umbau.** Aufspielen über die Weboberfläche des Originals; Schalter, Klemmen und
   Eingangsfunktionen arbeiten wie gewohnt, die Einstellungen des Originals lassen sich
   übernehmen.
3. **Keine versteckte Ladestrom-Begrenzung.** Den höchsten Strom bestimmen allein der
   Drehschalter und die Hardware: Belastbarkeit des Ladekabels und was das Fahrzeug selbst
   zulässt. Alles Weitere sind Vorgaben, die du selbst einstellst (evcc, Eingänge), und die
   Übersicht zeigt jederzeit, was gerade begrenzt, zum Beispiel „begrenzt durch Kabel (20 A)“.
4. **Anbindung an evcc, Home Assistant und Energiezähler.** evcc über die Vorlage
   `tinkerforge-warp-ws`, etwa zum Laden mit PV-Überschuss; MQTT mit Home-Assistant-Erkennung
   (das Gerät legt sich selbst an); Zähler ABB B23, Eastron SDM630 und SDM72D-M über RS-485.
5. **Oszilloskop für das Ladesignal.** Ein Knopfdruck zeigt den Verlauf der Signalleitung zum
   Fahrzeug über eine Periode, mit den Spannungen der Fahrzeugzustände und dem Tastgrad. Lädt ein
   Auto nicht, sieht man sofort, ob es seinen Zustand richtig meldet.
6. **Aufgeräumte Weboberfläche.** Deutsch, auch auf dem Handy bedienbar, ohne Cloud; eine
   Expertenansicht zeigt bei Bedarf jeden Parameter mit Erklärung.
7. **Nachvollziehbar.** Ereignisprotokoll, das Neustarts übersteht, Fehler mit Grund und
   Rücksetzbedingung, Verlauf über 48 Stunden.
8. **Sicherheit im Blick.** Fehlerstromüberwachung mit Selbsttest vor jedem Laden,
   Schützüberwachung, eigener Schutzablauf im Millisekundentakt, Watchdog und Prüfsumme der
   Firmware.
9. **Updates mit Netz und doppeltem Boden.** Die Weboberfläche prüft die Datei vor dem
   Hochladen und das Ergebnis danach; über den Reset-Taster gibt es einen Notweg.
10. **Offen.** Quelltext unter Apache-2.0, Fehler lassen sich beheben, neue Funktionen ergänzen;
    auf dem PC läuft die ganze Firmware als Simulation zum Ausprobieren.

## KI-Unterstützung

Wie unschwer zu erkennen ist, ist Wallfree mit sehr viel KI-Unterstützung entstanden. Ohne diese
Hilfe wäre es nicht möglich gewesen, das Projekt in so kurzer Zeit umzusetzen. Vermutlich hätte
ich es dann gar nicht gemacht, weil meine Freizeit es nicht hergegeben hätte. Meine langjährige
Erfahrung im Embedded-Bereich versetzt mich aber in die Lage, zu beurteilen und zu überblicken,
was ich hier gebaut habe.

## Stand

**Status:** Firmware vollständig nach Spezifikation implementiert und auf dem PC getestet
(Unit-Tests, Ende-zu-Ende-Simulation, Browser, evcc). An der Steuerung einer wallbe Eco 2.0
**ohne Last** geprüft: Ein-/Ausgänge, Verriegelung, Netz unter Last, MQTT, Update über die
Weboberfläche und Rückweg zur Originalfirmware, mit Prüfstecker auch CP-PWM, Schütz und
Fehlerstrom-Abschaltung. An einer zweiten wallbe Eco 2.0 lädt Wallfree ein Fahrzeug
(einphasig, 16 A) mit evcc im Dauerbetrieb. **Dreiphasiges Laden und andere Fahrzeuge sind
nicht geprüft.**
Eine Ladesteuerung schaltet Netzspannung und überwacht Fehlerströme. Fehler in der Firmware
können Menschen gefährden. Software-Tests belegen keine elektrische Sicherheit.

## Funktionen

**Laden**

- Ladeablauf nach IEC 61851-1: Control Pilot mit PWM, Kabelerkennung (Proximity), Ladeschütz,
  Steckerverriegelung mit Rückmeldung (dauernd wie bei Phoenix oder gepulst wie bei wallbe,
  einstellbar).
- Alle Betriebsarten, die DIP-Schalter und Drehschalter der Steuerung erlauben, dazu die
  Funktionen der fünf Eingänge und vier Ausgänge wie in der Originalfirmware.
- Fehlerstromüberwachung mit Selbsttest des Sensors, Schützüberwachung (Spannung hinter dem
  Schütz), Prüfung von CP, Kabelkodierung und Versorgung; bei Fehlern sicherer Zustand (Schütz
  aus, Ladesignal weg). Überstromabschaltung ist vorbereitet, aber ohne Messquelle der
  Ladelogik nicht verfügbar (der Energiezähler dient nur der Anzeige).
- Eigener Schutzthread im 1-ms-Takt, Watchdog, geordnetes Ladeende vor jedem Neustart, Prüfsumme
  des eigenen Abbilds (ein beschädigtes Abbild lädt nicht).

**Anbindung**

- [evcc](https://evcc.io) über die Vorlage `tinkerforge-warp-ws`: Wallfree spricht die WARP-API
  (HTTP und WebSocket) mit Benutzer und Passwort (Digest).
- MQTT mit Zuständen, Ereignissen und optionaler Stromvorgabe; Home-Assistant-Erkennung
  (Gerät mit Sensoren und Ladestrom-Feld legt sich selbst an); Broker per Name oder Adresse.
- Modbus TCP wie bei wallbe/Compleo (ab Werk aus, ohne Anmeldung): Registertabelle der
  wallbe Eco 2.0 für die evcc-Vorlage `wallbe`, Home Assistant oder ioBroker; Freigabe,
  Ladestrom und Einstellungen schreibbar wie im Original.
- Energiezähler über RS-485/Modbus RTU zur Anzeige und für evcc: ABB B23, Eastron SDM630,
  Eastron SDM72D-M (beide Versionen). Nicht für Schutzfunktionen.
- Uhrzeit per Zeitserver (SNTP).

**Weboberfläche** (im Flash, ohne Cloud)

- Übersicht mit Zustand, Ladestrom und Vorgabe-Tasten, letzten Ereignissen.
- Status: Verlauf über 48 h, Zustand von Netzwerk, Uhrzeit, MQTT und Zähler, Fehler mit
  Rücksetzbedingung, Ereignisprotokoll (übersteht Neustarts, mit Fehlversuchen bei der Anmeldung).
- Einrichtungsassistent nach dem Umrüsten: übernimmt die Einstellungen der Originalfirmware,
  zeigt die Stellung der Schalter, stellt die Frontanzeige ein; bis zum Abschluss kein Laden.
- Einstellungen für Netzwerk, MQTT, Modbus, Zähler und Anmeldedaten.
- Expertenansicht (je Browser einschaltbar): Parameter der Ladelogik mit Bereich,
  Werkseinstellung und Erklärung, Ladestromgrenzen, Zählerwerte, innere Zustände der
  Ladelogik, CP-Oszilloskop.
- Firmware-Update über den Bootloader der Steuerung, mit Vorprüfung der Datei und Prüfung
  des Ergebnisses.
- Bedienungsanleitung: [docs/anleitung/weboberflaeche.md](docs/anleitung/weboberflaeche.md);
  Vergleich mit der Originaloberfläche: [docs/vergleich-weboberflaeche.md](docs/vergleich-weboberflaeche.md).

**Wartung**

- Rückweg zur Originalfirmware über denselben Bootloader; die Originaleinstellungen bleiben
  dabei erhalten (auf einer Steuerung geprüft). Ein Import dieser Einstellungen in Wallfree ist
  eingebaut (auf einer Steuerung geprüft).
- Konsole in der Weboberfläche für Diagnose (Expertenansicht, mit Anmeldung).
- Notweg zum Bootloader über den Reset-Taster, falls die Weboberfläche nicht mehr erreichbar ist.
- Kompletter Simulator auf dem PC: die ganze Firmware mit nachgebildeter Hardware, Fahrzeug,
  Zähler und Bootloader, Weboberfläche und evcc wie an der echten Steuerung.

**Nicht enthalten:** OCPP, RFID (als Erweiterung vorgemerkt), Mobilfunk, Lastmanagement mehrerer Boxen (kann
evcc), HTTPS.

## Inhalt

| Pfad | Inhalt |
| --- | --- |
| [docs/umruesten.md](docs/umruesten.md) | Wallfree aufspielen, Rückweg zur Originalfirmware, wenn etwas schiefgeht |
| [docs/hardware.md](docs/hardware.md) | Hardware der Steuerung: Anschlüsse, Drehschalter, DIP-Schalter, Ein- und Ausgänge, LEDs, Reset-Taster |
| [docs/unterschiede-originalfirmware.md](docs/unterschiede-originalfirmware.md) | Unterschiede zur Originalfirmware mit Grund, Hinweise zum Umrüsten und zum Rückweg |
| [docs/technik-und-lizenzen.md](docs/technik-und-lizenzen.md) | Verwendete Technik (Zephyr, Preact/htm, Testwerkzeuge) und Lizenzen der eingebundenen Software |
| [docs/soll-spezifikation.md](docs/soll-spezifikation.md) | Soll-Verhalten der Firmware (Kennungen `SOLL-*`), Entscheidungen F1..F39 |
| [docs/architektur.md](docs/architektur.md) | Rahmenentscheidungen mit Begründung: Zephyr, Speicheraufteilung, Bootloader, Parameterspeicher, evcc/WARP, Inbetriebnahmestufen |
| [docs/implementierung.md](docs/implementierung.md) | Implementierungsstand, Zuordnung Modul -> SOLL, Festlegungen, Ressourcen, Fallstricke |
| [docs/test-und-simulation.md](docs/test-und-simulation.md) | PC-Tests, Ende-zu-Ende-Simulation, Browser-Durchlauf, evcc-Test |
| [docs/simulation-bedienung.md](docs/simulation-bedienung.md) | Simulation starten und bedienen (Optionen, Shell-Kommando `sim`, Beispielabläufe) |
| [docs/pruefstecker.md](docs/pruefstecker.md) | Prüfstecker (Bauanleitung) und Prüfablauf mit Fahrzeugnachbildung |
| [docs/pruefprotokoll.md](docs/pruefprotokoll.md) | Prüfungen an der Hardware mit Einzelwerten: Prüfstecker, Schütz, Fehlerstrom, Laden mit Fahrzeug, Befunde |
| [docs/vergleich-weboberflaeche.md](docs/vergleich-weboberflaeche.md) | Weboberfläche vorher und nachher: was aus den Seiten der Originaloberfläche wird |
| [docs/anleitung/weboberflaeche.md](docs/anleitung/weboberflaeche.md) | Bedienungsanleitung der Weboberfläche (PDF: `scripts/anleitung-pdf.sh`) |
| [boards/phoenix/ev_cc_ac1/](boards/phoenix/ev_cc_ac1/) | Zephyr-Board-Beschreibung (Pins aus der Originalfirmware, an einer wallbe Eco 2.0 bestätigt) |
| [app/](app/) | Anwendung für die Steuerung: Hardwareschicht, Threads, Shell; zusätzlich als PC-Simulation |
| [include/wallfree/evse/](include/wallfree/evse/), [lib/evse/](lib/evse/) | Ladelogik als Zephyr-Modul, reines C ohne Hardwarebezug |
| [include/wallfree/nvm/](include/wallfree/nvm/), [lib/nvm/](lib/nvm/) | Parameterspeicher (Log-Format in Sektor 7) und Leser für den Originalbereich, reines C |
| [include/wallfree/api/](include/wallfree/api/), [lib/api/](lib/api/) | Digest-Anmeldung, JSON, Abbildung der Ladelogik auf die WARP-angelehnte API, reines C |
| [include/wallfree/meter/](include/wallfree/meter/), [lib/meter/](lib/meter/) | Energiezähler über Modbus RTU, nur Anzeige: Modelltabellen, Dekodierung, Plausibilität, Fehlerzähler; reines C, Bus gekapselt |
| [patches/zephyr/](patches/zephyr/) | Patches am Zephyr-Baum (WebSocket-Anmeldung vor dem Upgrade prüfen, Paketleck beim Schließen von Sockets, Zeitverlust des SysTick-Zeitgebers), Anwenden mit `scripts/zephyr-patches.sh` |
| [web/](web/) | Weboberfläche (Preact + htm, gzip im Flash); Fremdcode unter [web/vendor/](web/vendor/) mit eigenen Lizenzen |
| [tests/](tests/) | PC-Tests (ztest auf `native_sim/native/64`), Aufruf `scripts/run-tests.sh`; Ende-zu-Ende-Tests in [tests/e2e/](tests/e2e/), Aufruf `scripts/run-e2e.sh` |
| [scripts/](scripts/), [tools/evcc/](tools/evcc/) | Bauen, Testen, Simulation, Update, Zähler-Nachbildung; evcc-Konfigurationen für die Tests |
| [mechanik/abstandshalter-ladedose/](mechanik/abstandshalter-ladedose/) | Abstandshalter für die Typ-2-Ladedose (3D-Druck), unabhängig von der Firmware |

## Bauen

Zephyr v4.4.2, Zephyr-SDK 1.0.1, dazu eigene Patches an Zephyr
([patches/zephyr/](patches/zephyr/): WebSocket-Anmeldung vor dem Upgrade, Paketleck beim Schließen von Sockets, Zeitverlust des SysTick-Zeitgebers). Einmal
anwenden, der Bau bricht sonst mit Hinweis ab:

```sh
scripts/zephyr-patches.sh
cd ~/zephyrproject && . .venv/bin/activate && cd zephyr
west build -p always -b ev_cc_ac1/stm32f207xx /pfad/zu/wallfree/app -d /pfad/zu/wallfree/build/ev_cc_ac1
```

Einfacher: `scripts/build-image.sh` baut und legt das Abbild als `build/wallfree-f207-<version>.bin`
ab (Version aus der Datei `VERSION`, bei Zwischenständen mit Commit im Namen; bis Version 0.2
ohne den Zusatz `f207`).

Es gibt die Steuerung auch selten mit einem STM32F437 statt des STM32F207 (gleiche Pinbelegung,
anderer Bootloader des Herstellers). Dafür ist das Ziel `ev_cc_ac1/stm32f437xx` gedacht
(`scripts/build-image.sh --f437`, Abbild `build/wallfree-f437-<version>.bin`); es startet auf einer
solchen Steuerung, ist darüber hinaus noch nicht geprüft und lässt sich nicht über die
Weboberfläche aufspielen.

Das Abbild `build/ev_cc_ac1/zephyr/zephyr.bin` trägt am Ende eine Prüfsumme
(`scripts/image-trailer.py`) und wird über die Weboberfläche (System, Firmware-Update) an den
Bootloader der Steuerung übergeben; Ablauf in der Anleitung.

## Testen (PC)

Ladelogik (`lib/evse`), Parameterspeicher (`lib/nvm`), API-Bausteine (`lib/api`) und Zähler
(`lib/meter`) sind reines C und werden für `native_sim/native/64` als Linux-Programm gebaut und
mit ztest geprüft:

```sh
scripts/run-tests.sh              # alle Suiten über twister
scripts/run-tests.sh --simple     # ohne twister; Logs unter build/tests/<suite>.log/.run
scripts/run-tests.sh --coverage   # zusätzlich Abdeckung von lib/ (gcovr)
```

Ende-zu-Ende: die ganze Anwendung als PC-Simulation (`native_sim`, Hardwaremodell statt
TIM1/ADC/GPIO, Host-Sockets, Flash-Datei) gegen HTTP, Digest, WebSocket, Shell, Neustarts und
einen lokalen MQTT-Broker (Mosquitto, sonst werden diese Tests übersprungen):

```sh
scripts/run-e2e.sh                # bauen und tests/e2e ausführen
scripts/sim-run.sh                # zum Ausprobieren: http://127.0.0.1:8081/, Telnet 127.0.0.1:2323
```

Bedienung der Simulation: [docs/simulation-bedienung.md](docs/simulation-bedienung.md).

Details und Ergebnisse: [docs/test-und-simulation.md](docs/test-und-simulation.md). Nicht
abgedeckt: die echte Hardwareschicht (`hw_stm32.c`, `hw_gpio.c`) und das Ethernet; diese sind
nur auf der Steuerung geprüft (Stand in [docs/implementierung.md](docs/implementierung.md#prüfungen-auf-der-steuerung)).
Bestandene Tests belegen keine elektrische Sicherheit.

## Herkunft der Befunde

Die Spezifikation stützt sich auf eine statische Analyse der Originalfirmware. Die
Analysebelege liegen in einem separaten, nicht veröffentlichten Repository (`wallbe2`), weil
es urheberrechtlich geschützte Originaldateien enthält. Verweise der Form
`../../wallbe2/...` funktionieren nur, wenn beide Repositories nebeneinander liegen.

## Zugriff über das Netz

- HTTP-API auf Port 80 mit HTTP-Digest (MD5). Werkszugang `admin` / `wallfree`; bis zur
  Änderung über `POST /credentials` (`{"user": ..., "password": ...}`) ist nur diese
  Ressource erreichbar.
- Weboberfläche unter `http://<Adresse>/` mit denselben Zugangsdaten. Vorschau ohne Hardware:
  `scripts/web-preview.py` (Attrappen der API, nur lokal), dann `http://127.0.0.1:8080/`.
- evcc: Vorlage `tinkerforge-warp-ws` mit Adresse, Benutzer und Passwort.
- **Keine Verschlüsselung (kein TLS):** Wer im LAN mitliest, sieht alle Daten und kann
  mitgeschnittene Anfragen bis zum nächsten Neustart wiederholen. Das Passwort selbst wird
  nicht übertragen. Die Wallbox nur in einem vertrauenswürdigen Netz betreiben.
- Kein Zugang ohne Anmeldung: kein Telnet; die Konsole nutzt dieselbe Anmeldung wie Oberfläche und API.

## Lizenz

Apache-2.0, siehe [LICENSE](LICENSE). Ausnahme: Fremdcode unter [web/vendor/](web/vendor/) (htm: Apache-2.0, Preact: MIT, siehe dortige README). Lizenzen der Software im Firmware-Abbild: [Technik und Lizenzen](docs/technik-und-lizenzen.md); die Steuerung zeigt sie unter System.
