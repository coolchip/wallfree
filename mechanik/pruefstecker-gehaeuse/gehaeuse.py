# SPDX-License-Identifier: Apache-2.0
#
# Gehaeuse fuer den Pruefstecker (Lochrasterplatine 60 x 80 mm, docs/pruefstecker.md).
#
# Erzeugt drei Teile fuer den 3D-Druck:
#   Unterteil - Boden mit vier Abstandsbolzen, Waende bis zur Oberseite der Platine.
#   Deckel    - Waende ab Oberseite Platine, Deckplatte mit Loechern fuer Drehschalter S6,
#               Kippschalter S1..S3, Tasterstoessel S4/S5 und Schrauben der Klemme,
#               Aussparung fuer die Leitungen an der Klemme, Beschriftung vertieft.
#   Stoessel  - verlaengert die Taster S4/S5 bis durch den Deckel (2 Stueck drucken).
#
# Vier Schrauben M2 von unten durch Boden, Abstandsbolzen und Platine in Gewindeeinsaetze
# in den Saeulen des Deckels halten alles zusammen; die Platine wird dazwischen geklemmt.
#
# Aufruf:  freecadcmd gehaeuse.py
# Ergebnis im Verzeichnis dieser Datei: gehaeuse.FCStd, *.step, *.stl
#
# Koordinaten der Platine: X nach rechts (0..60), Y von der Klemmenkante nach hinten (0..80),
# Z = 0 Oberseite der Platine. Draufsicht mit der Klemme unten. Alle Masse in mm.
# Mit "geschaetzt" markierte Lagen stammen aus einem Foto und sind nachzumessen.

import math
import os

import FreeCAD as App
import MeshPart
import Part

# ---------------------------------------------------------------- Platine
PLATINE_B = 60.0
PLATINE_L = 80.0
PLATINE_T = 1.45
LOETSEITE = 2.0          # Loetpunkte unten hoechstens
LUFT = 0.5               # Platine bis Innenwand, je Seite

# Befestigungsloecher der Platine (geschaetzt)
LOCH_RAND = 2.5          # Mitte Loch bis Plattenkante
LOCH_D = 2.0
LOECHER = [(x, y) for x in (LOCH_RAND, PLATINE_B - LOCH_RAND)
           for y in (LOCH_RAND, PLATINE_L - LOCH_RAND)]

# ---------------------------------------------------------------- Bauteile
# Drehschalter S6: Gewinde 9,5 mm, Ende Gewinde 29,9 mm ueber Unterseite Platine
S6_XY = (37.0, 31.0)     # geschaetzt
S6_GEWINDE_D = 9.5
S6_GEWINDE_ENDE = 29.9 - PLATINE_T
S6_GEWINDE_L = 7.0       # geschaetzt; Schulter (Gehaeuseoberkante) = Deckelunterseite
S6_STIFT_R = 8.5         # Verdrehstift: Abstand zur Achse (geschaetzt)
S6_STIFT_W = 190.0       # Winkel, 0 = rechts, 90 = hinten (geschaetzt)
S6_STIFT_D = 3.0         # Loch fuer den Stift
# Rastungen: 6 Stellungen ueber 180 Grad; Winkel der ersten Stellung und Drehsinn
S6_START_W = 180.0       # Zeiger in Stellung 1 (offen), 180 = links (anzunehmen)
S6_SCHRITT_W = -36.0     # negativ = im Uhrzeigersinn
S6_TEXTE = ["aus", "13A", "20A", "32A", "63A", "47Ω"]
S6_TEXT_R = 13.8        # Innenkante der Texte (Drehknopf hoechstens 22 mm)

# Taster S4/S5 (6 x 6 mm, Hoehe 5,2 mm, gedrueckt 4,9 mm)
TASTER = {"S5": (14.1, 46.2), "S4": (13.3, 28.3)}   # geschaetzt, Zuordnung zu bestaetigen
TASTER_TEXT2 = {"S4": "CP-PE", "S5": "Diode"}
TASTER_H = 5.2
STOESSEL_LUFT = 0.2      # Stoessel ueber dem Taster in Ruhe
STOESSEL_D = 5.0         # Schaft durch den Deckel
STOESSEL_D_UNTEN = 3.5   # Spitze auf dem Taster
STOESSEL_UEBERSTAND = 2.5
KRAGEN_D = 8.0
KRAGEN_T = 1.5
HUELSE_D_INNEN = 8.6
HUELSE_WAND = 1.2
HUELSE_L = 6.0

# Kippschalter S1..S3 (frei verdrahtet), Gewinde 4,88 mm mit Nut 1 mm
KIPP = {"S1": (12.0, 68.0), "S2": (26.0, 68.0), "S3": (40.0, 68.0)}
KIPP_TEXT2 = {"S1": "B", "S2": "C", "S3": "D"}
KIPP_LOCH_D = 5.2
NASE_B = 0.9             # Nase im Loch, greift in die Nut
NASE_T = 0.5
NASE_W = 90.0            # Lage der Nase, 90 = nach hinten

# Schraubklemme 3-polig, Raster 5 mm, Leitungseinfuehrung nach vorn
KLEMME_X = 16.2          # Mitte (geschaetzt)
KLEMME_RASTER = 5.0
KLEMME_B = 16.0
KLEMME_H = 10.0          # ueber der Platine
KLEMME_SCHRAUBE_Y = 5.0  # Schrauben von der Plattenkante (geschaetzt)
KLEMME_TEXTE = ["CP", "PE", "PP"]   # von links nach rechts
SCHRAUBER_D = 4.5

# ---------------------------------------------------------------- Gehaeuse
WAND = 2.0
BODEN_T = 2.5
DECKEL_T = 2.5
ECK_R = 3.0
BOLZEN_H = LOETSEITE + 2.0
BOLZEN_D = 6.0
SCHRAUBE_D = 2.4         # Durchgang M2
SENKUNG_D = 4.5          # Kopf ISO 7380 M2 (3,5 mm)
SENKUNG_T = 1.5
SAEULE_D = 6.5
EINSATZ_D = 3.2          # Gewindeeinsatz M2 zum Einschmelzen
EINSATZ_TIEFE = 6.0
TEXT_H = 3.5
TEXT_H2 = 2.5
TEXT_TIEFE = 0.6
SCHRIFT = "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf"

INNEN_H = S6_GEWINDE_ENDE - S6_GEWINDE_L       # Deckelunterseite ueber Platine
OBEN = INNEN_H + DECKEL_T
X0, X1 = -LUFT - WAND, PLATINE_B + LUFT + WAND
Y0, Y1 = -LUFT - WAND, PLATINE_L + LUFT + WAND
Z_BODEN = -(PLATINE_T + BOLZEN_H + BODEN_T)


# ---------------------------------------------------------------- Hilfen
def kasten(x0, x1, y0, y1, z0, z1, r):
    box = Part.makeBox(x1 - x0, y1 - y0, z1 - z0, App.Vector(x0, y0, z0))
    if r <= 0:
        return box
    kanten = [k for k in box.Edges
              if abs(k.Vertexes[0].Point.z - k.Vertexes[1].Point.z) > 1e-6]
    return box.makeFillet(r, kanten)


def zyl(x, y, d, z0, z1):
    return Part.makeCylinder(d / 2, z1 - z0, App.Vector(x, y, z0))


def vereinige(formen):
    return formen[0].fuse(formen[1:]) if len(formen) > 1 else formen[0]


def text(s, x, y, h, z_oben, tiefe, radial=None):
    """Vertiefter Text, mittig um (x, y), als Koerper zum Abziehen.
    radial = (mitte, r, w): Text ausserhalb des Kreises r um mitte in Richtung w."""
    zeichen = Part.makeWireString(s, os.path.dirname(SCHRIFT) + "/",
                                  os.path.basename(SCHRIFT), h, 0)
    flaechen = []
    for wires in zeichen:
        if wires:
            flaechen.append(Part.makeFace(wires, "Part::FaceMakerBullseye"))
    form = Part.makeCompound(flaechen)
    bb = form.BoundBox
    if radial:
        mitte, r, w = radial
        c, si = math.cos(math.radians(w)), math.sin(math.radians(w))
        r += abs(c) * bb.XLength / 2 + abs(si) * bb.YLength / 2
        x, y = mitte[0] + r * c, mitte[1] + r * si
    form.translate(App.Vector(x - (bb.XMin + bb.XMax) / 2, y - (bb.YMin + bb.YMax) / 2,
                              z_oben - tiefe))
    return vereinige([f.extrude(App.Vector(0, 0, tiefe + 0.5)) for f in form.Faces])


def polar(xy, r, w):
    return (xy[0] + r * math.cos(math.radians(w)), xy[1] + r * math.sin(math.radians(w)))


# ---------------------------------------------------------------- Unterteil
def mache_unterteil():
    teil = kasten(X0, X1, Y0, Y1, Z_BODEN, 0, ECK_R)
    teil = teil.cut(kasten(-LUFT, PLATINE_B + LUFT, -LUFT, PLATINE_L + LUFT,
                           Z_BODEN + BODEN_T, 1, 1.0))
    z_bolzen = Z_BODEN + BODEN_T
    for x, y in LOECHER:
        teil = teil.fuse(zyl(x, y, BOLZEN_D, z_bolzen - 0.1, -PLATINE_T))
    for x, y in LOECHER:
        teil = teil.cut(zyl(x, y, SCHRAUBE_D, Z_BODEN - 1, 0))
        teil = teil.cut(zyl(x, y, SENKUNG_D, Z_BODEN - 1, Z_BODEN + SENKUNG_T))
    return teil.removeSplitter()


# ---------------------------------------------------------------- Deckel
def mache_deckel():
    teil = kasten(X0, X1, Y0, Y1, 0, OBEN, ECK_R)
    teil = teil.cut(kasten(-LUFT, PLATINE_B + LUFT, -LUFT, PLATINE_L + LUFT, -1, INNEN_H, 1.0))

    # Saeulen an den Befestigungsloechern, mit Gewindeeinsatz von unten
    for x, y in LOECHER:
        teil = teil.fuse(zyl(x, y, SAEULE_D, 0, INNEN_H + 0.1))
    # Fuehrungshuelsen der Stoessel
    for x, y in TASTER.values():
        teil = teil.fuse(zyl(x, y, HUELSE_D_INNEN + 2 * HUELSE_WAND,
                             INNEN_H - HUELSE_L, INNEN_H + 0.1))

    loecher = []
    for x, y in LOECHER:
        loecher.append(zyl(x, y, EINSATZ_D, -1, EINSATZ_TIEFE))
    for x, y in TASTER.values():
        loecher.append(zyl(x, y, HUELSE_D_INNEN, INNEN_H - HUELSE_L - 1, INNEN_H))
        loecher.append(zyl(x, y, STOESSEL_D + 0.4, INNEN_H - 1, OBEN + 1))
    # Drehschalter mit Verdrehstift
    loecher.append(zyl(*S6_XY, S6_GEWINDE_D + 0.5, INNEN_H - 1, OBEN + 1))
    loecher.append(zyl(*polar(S6_XY, S6_STIFT_R, S6_STIFT_W), S6_STIFT_D, INNEN_H - 1, OBEN + 1))
    # Kippschalter
    for x, y in KIPP.values():
        loecher.append(zyl(x, y, KIPP_LOCH_D, INNEN_H - 1, OBEN + 1))
    # Klemme: Aussparung in der Vorderwand und Loecher fuer den Schraubendreher
    loecher.append(Part.makeBox(KLEMME_B + 1, LUFT + WAND + 2, KLEMME_H + 0.5,
                                App.Vector(KLEMME_X - (KLEMME_B + 1) / 2, Y0 - 1, -1)))
    for i in (-1, 0, 1):
        loecher.append(zyl(KLEMME_X + i * KLEMME_RASTER, KLEMME_SCHRAUBE_Y, SCHRAUBER_D,
                           INNEN_H - 1, OBEN + 1))
    teil = teil.cut(vereinige(loecher))

    # Nasen in den Loechern der Kippschalter
    r = KIPP_LOCH_D / 2
    for x, y in KIPP.values():
        nase = Part.makeBox(NASE_T + 0.3, NASE_B, DECKEL_T,
                            App.Vector(r - NASE_T, -NASE_B / 2, INNEN_H))
        nase.rotate(App.Vector(0, 0, 0), App.Vector(0, 0, 1), NASE_W)
        nase.translate(App.Vector(x, y, 0))
        teil = teil.fuse(nase.common(zyl(x, y, KIPP_LOCH_D, INNEN_H, OBEN)))

    # Beschriftung
    texte = []
    for name, (x, y) in KIPP.items():
        texte.append(text(name, x, y - 6.5, TEXT_H, OBEN, TEXT_TIEFE))
        texte.append(text(KIPP_TEXT2[name], x, y - 10.5, TEXT_H2, OBEN, TEXT_TIEFE))
    for name, (x, y) in TASTER.items():
        texte.append(text(name, x - 8.5, y + 1.6, TEXT_H, OBEN, TEXT_TIEFE))
        texte.append(text(TASTER_TEXT2[name], x - 8.5, y - 2.4, TEXT_H2, OBEN, TEXT_TIEFE))
    for i, s in enumerate(KLEMME_TEXTE):
        texte.append(text(s, KLEMME_X + (i - 1) * KLEMME_RASTER, KLEMME_SCHRAUBE_Y + 4.5,
                          2.0, OBEN, TEXT_TIEFE))
    for i, s in enumerate(S6_TEXTE):
        w = S6_START_W + i * S6_SCHRITT_W
        texte.append(text(s, 0, 0, TEXT_H2, OBEN, TEXT_TIEFE, (S6_XY, S6_TEXT_R, w)))
        strich = Part.makeBox(1.8, 0.8, TEXT_TIEFE + 0.5,
                              App.Vector(11.0, -0.4, OBEN - TEXT_TIEFE))
        strich.rotate(App.Vector(0, 0, 0), App.Vector(0, 0, 1), w)
        strich.translate(App.Vector(S6_XY[0], S6_XY[1], 0))
        texte.append(strich)
    w_mitte = S6_START_W + 2.5 * S6_SCHRITT_W + 180
    texte.append(text("S6 PP", *polar(S6_XY, 15.0, w_mitte), TEXT_H, OBEN, TEXT_TIEFE))
    teil = teil.cut(vereinige(texte))
    return teil.removeSplitter()


# ---------------------------------------------------------------- Stoessel
def mache_stoessel(x, y):
    z_spitze = TASTER_H + STOESSEL_LUFT
    z_kragen = INNEN_H - KRAGEN_T - STOESSEL_LUFT
    teil = zyl(x, y, STOESSEL_D_UNTEN, z_spitze, z_kragen + 0.1)
    teil = teil.fuse(zyl(x, y, KRAGEN_D, z_kragen, z_kragen + KRAGEN_T))
    oben = zyl(x, y, STOESSEL_D, z_kragen + KRAGEN_T - 0.1, OBEN + STOESSEL_UEBERSTAND)
    kante = [k for k in oben.Edges if abs(k.Vertexes[0].Point.z - (OBEN + STOESSEL_UEBERSTAND)) < 1e-6]
    oben = oben.makeChamfer(0.6, kante)
    return teil.fuse(oben).removeSplitter()


# ---------------------------------------------------------------- Modell der Platine
def mache_platine():
    """Nur zur Kontrolle im FCStd, wird nicht gedruckt."""
    teile = [Part.makeBox(PLATINE_B, PLATINE_L, PLATINE_T, App.Vector(0, 0, -PLATINE_T))]
    teile.append(zyl(*S6_XY, 26.0, 0, INNEN_H))
    teile.append(zyl(*S6_XY, S6_GEWINDE_D, INNEN_H, S6_GEWINDE_ENDE))
    teile.append(zyl(*polar(S6_XY, S6_STIFT_R, S6_STIFT_W), 2.0, INNEN_H - 1, INNEN_H + 2))
    for x, y in TASTER.values():
        teile.append(Part.makeBox(6, 6, TASTER_H, App.Vector(x - 3, y - 3, 0)))
    teile.append(Part.makeBox(KLEMME_B - 1, 8, KLEMME_H,
                              App.Vector(KLEMME_X - (KLEMME_B - 1) / 2, 0.8, 0)))
    return vereinige(teile)


# ---------------------------------------------------------------- Ausgabe
def main():
    hier = os.path.dirname(os.path.abspath(__file__))
    doc = App.newDocument("Pruefstecker_Gehaeuse")
    x, y = TASTER["S4"]
    teile = {"Unterteil": mache_unterteil(), "Deckel": mache_deckel(),
             "Stoessel": mache_stoessel(x, y)}
    for name, form in teile.items():
        if not form.isValid():
            raise RuntimeError(name + ": ungueltige Geometrie")
        obj = doc.addObject("Part::Feature", name)
        obj.Shape = form
        pfad = os.path.join(hier, "gehaeuse-%s" % name.lower())
        form.exportStep(pfad + ".step")
        mesh = MeshPart.meshFromShape(Shape=form, LinearDeflection=0.05,
                                      AngularDeflection=0.2)
        mesh.write(pfad + ".stl")
    s5 = doc.addObject("Part::Feature", "Stoessel_S5")
    s5.Shape = mache_stoessel(*TASTER["S5"])
    modell = doc.addObject("Part::Feature", "Platine_Modell")
    modell.Shape = mache_platine()
    doc.recompute()
    doc.saveAs(os.path.join(hier, "gehaeuse.FCStd"))
    print("Innenhoehe %.2f mm, Gehaeuse %.1f x %.1f x %.1f mm"
          % (INNEN_H, X1 - X0, Y1 - Y0, OBEN - Z_BODEN))


main()
