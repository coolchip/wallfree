# Gehäuse für den Prüfstecker

Gehäuse für die Platine des [Prüfsteckers](../../docs/pruefstecker.md) (Lochraster 60 × 80 mm,
1,45 mm). Gedacht für den 3D-Druck. **Entwurf:** Die Lagen der Bauteile sind aus einem Foto
geschätzt (im Skript mit „geschätzt“ markiert) und vor dem Druck nachzumessen.

![Vorschau](gehaeuse-vorschau.png)

## Druckteile

| Datei (`.stl` / `.step`) | Teil | Anzahl | Druckorientierung |
| --- | --- | --- | --- |
| `gehaeuse-unterteil` | Boden mit Abstandsbolzen | 1 | auf dem Boden |
| `gehaeuse-deckel` | Deckel mit Bedienteilen und Beschriftung | 1 | Oberseite nach unten |
| `gehaeuse-stoessel` | Stößel für die Taster S4 und S5 | 2 | auf dem Kopf stehend |

Dazu `gehaeuse.FCStd` (alle Teile und ein einfaches Modell der Platine) und `gehaeuse.py`
(Erzeugung, alle Maße als Parameter oben). Neu erzeugen nach Änderung der Parameter:

```bash
freecadcmd gehaeuse.py
```

Außenmaß 65 × 85 × 31,9 mm. Der Deckel liegt innen auf der Schulter des Drehschalters
(Beginn des Gewindes) auf, die Mutter des Drehschalters klemmt ihn von oben.

## Aufbau

- **Platine:** liegt auf vier Bolzen 4 mm über dem Boden (Lötpunkte bis 2 mm).
- **Verschraubung:** 4 × Schraube M2 × 10 (ISO 7380) von unten durch Boden, Bolzen und
  Platine in Gewindeeinsätze M2 (Bohrung 3,2 mm) in den Säulen des Deckels. Die Platine wird
  zwischen Bolzen und Säulen geklemmt.
- **Drehschalter S6:** Loch 10 mm für das Gewinde 9,5 mm, daneben ein Loch für den
  Verdrehstift. Rastungen 6 über 180°, Beschriftung aus, 13 A, 20 A, 32 A, 63 A, 47 Ω.
  Die Achse ragt 43 mm über das Gewinde hinaus; für einen Drehknopf bis 22 mm Durchmesser auf
  die Schaftlänge des Knopfs kürzen (meist 10 bis 15 mm über dem Gewinde).
- **Kippschalter S1 bis S3:** frei verdrahtet, Loch 5,2 mm mit Nase für die Nut im Gewinde.
- **Taster S4 und S5:** Stößel in Führungshülsen im Deckel, Kragen verhindert das
  Herausfallen; in Ruhe 0,2 mm über dem Taster, Überstand 2,5 mm.
- **Schraubklemme (CP, PE, PP):** Aussparung in der Vorderwand für die Leitungen, darüber
  Löcher 4,5 mm für den Schraubendreher.
