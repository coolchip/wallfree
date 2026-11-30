# Gehäuse für den Prüfstecker

Gehäuse für die Platine des [Prüfsteckers](../../docs/pruefstecker.md) (Lochraster 60 × 80 mm,
1,45 mm), gedacht für den 3D-Druck mit zweifarbiger Beschriftung. Außenmaß
81,5 × 103 × 30,9 mm.

![Vorschau](gehaeuse-vorschau.png)

## Druckteile

| Datei (`.stl` / `.step`) | Teil | Anzahl | Druckorientierung |
| --- | --- | --- | --- |
| `gehaeuse-unterteil` | Boden mit Bolzen und Schraubsäulen | 1 | auf dem Boden |
| `gehaeuse-deckel` | Deckel mit Bedienteilen | 1 | Oberseite nach unten |
| `gehaeuse-deckel-schrift` | Beschriftung, füllt die Vertiefungen im Deckel (0,6 mm) | 1 | mit dem Deckel |
| `gehaeuse-stoessel` | Stößel für die Taster S4 und S5 | 2 | auf dem Kopf stehend |

**Mehrfarbig** (z. B. Bambu Lab mit AMS): `gehaeuse-deckel.stl` und
`gehaeuse-deckel-schrift.stl` gemeinsam laden und als ein Objekt mit mehreren Teilen
übernehmen; beide haben denselben Ursprung. Der Schrift eine zweite Farbe zuweisen. Mit der
Oberseite nach unten liegt die Schrift in den ersten drei Schichten (0,2 mm), der
Farbwechsel kostet also wenig. Ohne zweite Farbe nur den Deckel drucken, die Schrift bleibt
dann vertieft.

Alle Texte sind 3,5 mm hoch (DejaVu Sans Bold), die Rastungen des Drehschalters sind Punkte
von 2 mm: Kleinere Schrift (2 bis 2,5 mm) und 0,8 mm breite Striche hafteten in der ersten
Schicht nicht und blieben an der Düse hängen. Die Klemmentexte stehen deshalb hochkant.

Dazu `gehaeuse.FCStd` (alle Teile und ein einfaches Modell der Platine) und `gehaeuse.py`
(Erzeugung, alle Maße als Parameter oben). Neu erzeugen nach Änderung der Parameter:

```bash
freecadcmd gehaeuse.py
```

## Teileliste

| Anz. | Teil | Verwendung |
| --- | --- | --- |
| 4 | Schraube M3 × 10, Flachkopf ISO 7380 oder Zylinderkopf ISO 4762 | von unten durch die Säulen des Unterteils |
| 4 | Gewindeeinsatz M3 zum Einschmelzen, Bohrung 4,0 mm, bis 8 mm lang | in den Säulen des Deckels |
| 1 | Drehknopf für die Achse des Drehschalters, höchstens 22 mm Durchmesser | |

## Aufbau

- **Platine:** liegt mit ihren Befestigungslöchern (2,5 mm, für M3 zu klein und zu nah am
  Rand) auf vier Bolzen mit Stiften, 4 mm über dem Boden (Lötpunkte bis 2 mm). Säulen im
  Deckel drücken die Ecken nieder; geschraubt wird nur Deckel an Unterteil, mit vier
  Schrauben M3 neben der Platine.
- **Drehschalter S6** (Lorlin Serie CK, Gewinde M10 × 0,75, 8 mm lang): Der Deckel liegt
  innen auf der Montagefläche (Beginn des Gewindes) auf, Innenhöhe 20,45 mm über der Platine.
  Zahnscheibe und Mutter kommen oben auf den Deckel. Frontplattenausschnitt nach Datenblatt
  (Loch 10,3 mm, Loch 3,2 mm für den Verdrehstift 9,5 mm neben der Achse), je 0,2 mm Zugabe
  für den Druck. Rastungen 6 über 180°,
  Beschriftung aus, 13 A, 20 A, 32 A, 63 A, 47 Ω, im Uhrzeigersinn von links über oben nach
  rechts. Die Achse (6 mm) ragt 43 mm über das Gewinde hinaus; auf die Schaftlänge des Drehknopfs
  kürzen (meist 10 bis 15 mm über dem Gewinde).
- **Kippschalter S1 bis S3:** frei verdrahtet, in einem Fach hinter der Platine (18 mm), weil
  sie mit den Lötfahnen 15 mm unter den Deckel ragen. Loch 5,2 mm mit Nase (0,3 mm) für die
  Nut im Gewinde.
- **Taster S4 und S5:** Stößel in Führungshülsen im Deckel, der Kragen verhindert das
  Herausfallen; in Ruhe 0,2 mm über dem Taster, Überstand 2,5 mm.
- **Schraubklemme (CP, PE, PP):** liegt in einer nach oben und vorn offenen Mulde; Leitungen
  von vorn einführen, Schrauben von oben.
