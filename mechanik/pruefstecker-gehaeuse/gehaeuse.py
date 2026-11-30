# SPDX-License-Identifier: Apache-2.0
#
# Gehaeuse fuer den Pruefstecker (Lochrasterplatine 60 x 80 mm, docs/pruefstecker.md).
#
# Erzeugt Teile fuer den 3D-Druck:
#   Unterteil      - Boden mit Bolzen fuer die Platine (Stifte in den Befestigungsloechern)
#                    und vier Saeulen fuer die Schrauben M3.
#   Deckel         - Deckplatte mit Drehschalter S6, Kippschaltern S1..S3, Stoesseln S4/S5,
#                    offener Mulde ueber der Schraubklemme, Beschriftung vertieft.
#   Deckel-Schrift - fuellt die Vertiefungen buendig (Mehrfarbdruck, zweite Farbe).
#   Stoessel       - verlaengert die Taster S4/S5 bis durch den Deckel (2 Stueck drucken).
#
# Vier Schrauben M3 von unten durch die Saeulen des Unterteils in Gewindeeinsaetze im Deckel.
# Die Platine liegt mit ihren Loechern auf Stiften und wird von Saeulen des Deckels
# niedergehalten; die Befestigungsloecher (2,5 mm, 1 mm vom Rand) sind fuer M3 zu klein.
#
# Aufruf:  freecadcmd gehaeuse.py
# Ergebnis im Verzeichnis dieser Datei: gehaeuse.FCStd, *.step, *.stl
#
# Koordinaten der Platine: X nach rechts (0..60), Y von der Klemmenkante nach hinten (0..80),
# Z = 0 Oberseite der Platine. Draufsicht mit der Klemme vorn (unten). Alle Masse in mm.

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

# Befestigungsloecher: 2,5 mm, Lochrand 1,0 mm (X) und 1,2 mm (Y) von der Kante
LOCH_D = 2.5
LOCH_X = 1.0 + LOCH_D / 2
LOCH_Y = 1.2 + LOCH_D / 2
LOECHER = [(x, y) for x in (LOCH_X, PLATINE_B - LOCH_X)
           for y in (LOCH_Y, PLATINE_L - LOCH_Y)]

# ---------------------------------------------------------------- Bauteile
# Drehschalter S6 (Lorlin Serie CK, Datenblatt): Gewinde M10 x 0,75, 8 mm lang, endet 29,9 mm
# ueber der Unterseite der Platine (gemessen). Frontplattenausschnitt laut Datenblatt:
# Loch 10,3 mm, Loch 3,2 mm fuer den Verdrehstift (3,05 mm, 2 mm hoch) 9,5 mm neben der Achse.
S6_XY = (44.7, 30.0)
S6_GEWINDE_D = 10.0
S6_GEWINDE_ENDE = 29.9 - PLATINE_T
S6_GEWINDE_L = 8.0       # Schulter (Montageflaeche) = Deckelunterseite
S6_LOCH_D = 10.5         # 10,3 laut Datenblatt, Zugabe fuer den Druck
S6_KOERPER_D = 26.2      # nur fuer das Modell
S6_STIFT_R = 9.5         # Verdrehstift: Abstand zur Achse
S6_STIFT_W = 190.0       # Richtung, 0 = rechts, 90 = hinten (aus Foto)
S6_STIFT_D = 3.4         # 3,2 laut Datenblatt, Zugabe fuer den Druck
# Rastungen: 6 Stellungen ueber 180 Grad; Winkel der ersten Stellung und Drehsinn
S6_START_W = 180.0       # Stellung 1 (offen) links
S6_SCHRITT_W = -36.0     # im Uhrzeigersinn; Anschlag gegen den Uhrzeigersinn = offen
S6_TEXTE = ["aus", "13A", "20A", "32A", "63A", "47Ω"]
S6_TEXT_R = 16.0        # Innenkante der Texte

# Taster S4/S5 (6 x 6 mm, Hoehe 5,2 mm, gedrueckt 4,9 mm)
TASTER = {"S5": (13.3, 47.8), "S4": (13.3, 29.9)}   # oben S5 (Diode), unten S4 (CP-PE)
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

# Kippschalter S1..S3 (frei verdrahtet) im Fach hinter der Platine: ragen mit Loetfahnen
# 15 mm unter den Deckel, ueber der Platine waere dafuer kein Platz.
FACH_L = 18.0            # Fach hinter der Platine
KIPP_Y = PLATINE_L + FACH_L / 2 + 0.5
KIPP = {"S1": (15.0, KIPP_Y), "S2": (30.0, KIPP_Y), "S3": (45.0, KIPP_Y)}
KIPP_TEXT2 = {"S1": "B", "S2": "C", "S3": "D"}
KIPP_LOCH_D = 5.2
NASE_B = 0.9             # Nase im Loch, greift in die Nut des Gewindes
NASE_T = 0.3
NASE_W = 90.0            # Lage der Nase, 90 = nach hinten

# Schraubklemme 3-polig, Leitungseinfuehrung nach vorn
KLEMME_X = (8.5, 24.2)
KLEMME_Y = (6.2, 14.1)
KLEMME_H = 10.0          # ueber der Platine
KLEMME_TEXTE = ["CP", "PE", "PP"]   # von links nach rechts
MULDE_LUFT = 0.8         # Mulde um die Klemme, oben und vorn offen

# ---------------------------------------------------------------- Gehaeuse
WAND = 2.0
BODEN_T = 2.5
DECKEL_T = 2.5
ECK_R = 3.0
BOLZEN_H = LOETSEITE + 2.0
BOLZEN_D = 5.0
STIFT_D = 2.2            # Stift in den Befestigungsloechern der Platine
STIFT_H = 1.2
NIEDERHALTER_D = 5.0     # Saeulen im Deckel auf den Plattenecken
# Verschraubung M3
SCHRAUBE_X = 4.75        # Saeulen neben der Platine, Abstand Mitte bis Plattenkante
SCHRAUBE_Y = (6.0, PLATINE_L + FACH_L - 6.0)
SAEULE_D = 8.0
SCHRAUBE_D = 3.4         # Durchgang M3
SENKUNG_D = 6.6          # Kopf ISO 7380 (5,7) oder ISO 4762 (5,5)
SENKUNG_T = 3.2          # tief genug auch fuer ISO 4762
EINSATZ_D = 4.0          # Gewindeeinsatz M3 zum Einschmelzen (z. B. 5,7 mm lang)
EINSATZ_TIEFE = 8.0
# Beschriftung
# Kleinere Schrift und feine Striche haften in der ersten Schicht nicht (Nutzer, P1S mit AMS):
# alle Texte 3,5 mm, Rastungen als Punkte 2 mm.
TEXT_H = 3.5
PUNKT_D = 2.0            # Rastungen des Drehschalters
PUNKT_R = 12.0           # Abstand zur Achse (Drehknopf hoechstens 22 mm)
TEXT_TIEFE = 0.6         # drei Schichten zu 0,2 mm
SCHRIFT = "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf"

INNEN_H = S6_GEWINDE_ENDE - S6_GEWINDE_L       # Deckelunterseite ueber Platine
OBEN = INNEN_H + DECKEL_T
IX0, IX1 = -SCHRAUBE_X - SAEULE_D / 2, PLATINE_B + SCHRAUBE_X + SAEULE_D / 2
IY0, IY1 = -0.5, PLATINE_L + FACH_L + 0.5
X0, X1, Y0, Y1 = IX0 - WAND, IX1 + WAND, IY0 - WAND, IY1 + WAND
Z_BODEN = -(PLATINE_T + BOLZEN_H + BODEN_T)
SCHRAUBEN = [(x, y) for x in (-SCHRAUBE_X, PLATINE_B + SCHRAUBE_X) for y in SCHRAUBE_Y]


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


def text(s, x, y, h, radial=None, drehung=0.0):
    """Text als Koerper OBEN - TEXT_TIEFE .. OBEN + 1, mittig um (x, y).
    radial = (mitte, r, w): Text ausserhalb des Kreises r um mitte in Richtung w.
    drehung: Winkel des Texts, 90 = von unten nach oben lesen."""
    zeichen = Part.makeWireString(s, os.path.dirname(SCHRIFT) + "/",
                                  os.path.basename(SCHRIFT), h, 0)
    flaechen = [Part.makeFace(w, "Part::FaceMakerBullseye") for w in zeichen if w]
    form = Part.makeCompound(flaechen)
    if drehung:
        form.rotate(App.Vector(0, 0, 0), App.Vector(0, 0, 1), drehung)
    bb = form.BoundBox
    if radial:
        mitte, r, w = radial
        c, si = math.cos(math.radians(w)), math.sin(math.radians(w))
        r += abs(c) * bb.XLength / 2 + abs(si) * bb.YLength / 2
        x, y = mitte[0] + r * c, mitte[1] + r * si
    form.translate(App.Vector(x - (bb.XMin + bb.XMax) / 2, y - (bb.YMin + bb.YMax) / 2,
                              OBEN - TEXT_TIEFE))
    return vereinige([f.extrude(App.Vector(0, 0, TEXT_TIEFE + 1)) for f in form.Faces])


def polar(xy, r, w):
    return (xy[0] + r * math.cos(math.radians(w)), xy[1] + r * math.sin(math.radians(w)))


def mulde():
    """Offener Raum ueber und vor der Klemme, durch Deckplatte und Vorderwand."""
    return Part.makeBox(KLEMME_X[1] - KLEMME_X[0] + 2 * MULDE_LUFT,
                        KLEMME_Y[1] + MULDE_LUFT - (Y0 - 1), OBEN + 2,
                        App.Vector(KLEMME_X[0] - MULDE_LUFT, Y0 - 1, -0.5))


# ---------------------------------------------------------------- Unterteil
def mache_unterteil():
    teil = kasten(X0, X1, Y0, Y1, Z_BODEN, 0, ECK_R)
    teil = teil.cut(kasten(IX0, IX1, IY0, IY1, Z_BODEN + BODEN_T, 1, 1.0))
    z_bolzen = Z_BODEN + BODEN_T
    for x, y in LOECHER:
        teil = teil.fuse(zyl(x, y, BOLZEN_D, z_bolzen - 0.1, -PLATINE_T))
        teil = teil.fuse(zyl(x, y, STIFT_D, -PLATINE_T - 0.1, -PLATINE_T + STIFT_H))
    for x, y in SCHRAUBEN:
        teil = teil.fuse(zyl(x, y, SAEULE_D, z_bolzen - 0.1, 0))
    for x, y in SCHRAUBEN:
        teil = teil.cut(zyl(x, y, SCHRAUBE_D, Z_BODEN - 1, 1))
        teil = teil.cut(zyl(x, y, SENKUNG_D, Z_BODEN - 1, Z_BODEN + SENKUNG_T))
    return teil.removeSplitter()


# ---------------------------------------------------------------- Deckel
def beschriftung():
    texte = []
    for name, (x, y) in KIPP.items():
        texte.append(text(name, x, PLATINE_L - 0.5, TEXT_H))
        texte.append(text(KIPP_TEXT2[name], x, PLATINE_L - 5.5, TEXT_H))
    for name, (x, y) in TASTER.items():
        texte.append(text(name, x - 10.5, y + 2.5, TEXT_H))
        texte.append(text(TASTER_TEXT2[name], x - 10.5, y - 2.5, TEXT_H))
    # Klemme: Raster etwa 5 mm, Texte daher hochkant hinter der Mulde
    breite = (KLEMME_X[1] - KLEMME_X[0]) / 3
    for i, s in enumerate(KLEMME_TEXTE):
        texte.append(text(s, KLEMME_X[0] + (i + 0.5) * breite,
                          KLEMME_Y[1] + MULDE_LUFT + WAND + 3.8, TEXT_H, drehung=90))
    for i, s in enumerate(S6_TEXTE):
        w = S6_START_W + i * S6_SCHRITT_W
        # seitliche Texte naeher an die Achse, die oberen weiter aussen (Abstand zueinander)
        r = S6_TEXT_R - 2.0 * math.cos(math.radians(w)) ** 2
        texte.append(text(s, 0, 0, TEXT_H, (S6_XY, r, w)))
        texte.append(zyl(*polar(S6_XY, PUNKT_R, w), PUNKT_D, OBEN - TEXT_TIEFE, OBEN + 1))
    w_mitte = S6_START_W + 2.5 * S6_SCHRITT_W + 180
    texte.append(text("S6 PP", *polar(S6_XY, 16.0, w_mitte), TEXT_H))
    return vereinige(texte)


def mache_deckel():
    teil = kasten(X0, X1, Y0, Y1, 0, OBEN, ECK_R)
    teil = teil.cut(kasten(IX0, IX1, IY0, IY1, -1, INNEN_H, 1.0))

    saeulen = [zyl(x, y, SAEULE_D, 0, INNEN_H + 0.1) for x, y in SCHRAUBEN]
    saeulen += [zyl(x, y, NIEDERHALTER_D, 0, INNEN_H + 0.1) for x, y in LOECHER]
    saeulen += [zyl(x, y, HUELSE_D_INNEN + 2 * HUELSE_WAND, INNEN_H - HUELSE_L, INNEN_H + 0.1)
                for x, y in TASTER.values()]
    # Wand um die Mulde, bis 0,5 mm ueber die Platine
    m = mulde().BoundBox
    saeulen.append(Part.makeBox(m.XLength + 2 * WAND, m.YMax + WAND - Y0, OBEN - 0.5,
                                App.Vector(m.XMin - WAND, Y0, 0.5)))
    teil = teil.fuse(vereinige(saeulen))

    loecher = [zyl(x, y, EINSATZ_D, -1, EINSATZ_TIEFE) for x, y in SCHRAUBEN]
    for x, y in TASTER.values():
        loecher.append(zyl(x, y, HUELSE_D_INNEN, INNEN_H - HUELSE_L - 1, INNEN_H))
        loecher.append(zyl(x, y, STOESSEL_D + 0.4, INNEN_H - 1, OBEN + 1))
    loecher.append(zyl(*S6_XY, S6_LOCH_D, INNEN_H - 1, OBEN + 1))
    loecher.append(zyl(*polar(S6_XY, S6_STIFT_R, S6_STIFT_W), S6_STIFT_D,
                       INNEN_H - 1, OBEN + 1))
    for x, y in KIPP.values():
        loecher.append(zyl(x, y, KIPP_LOCH_D, INNEN_H - 1, OBEN + 1))
    loecher.append(mulde())
    teil = teil.cut(vereinige(loecher))

    r = KIPP_LOCH_D / 2
    for x, y in KIPP.values():
        nase = Part.makeBox(NASE_T + 0.3, NASE_B, DECKEL_T,
                            App.Vector(r - NASE_T, -NASE_B / 2, INNEN_H))
        nase.rotate(App.Vector(0, 0, 0), App.Vector(0, 0, 1), NASE_W)
        nase.translate(App.Vector(x, y, 0))
        teil = teil.fuse(nase.common(zyl(x, y, KIPP_LOCH_D, INNEN_H, OBEN)))

    schrift = beschriftung().common(teil)
    return teil.cut(schrift).removeSplitter(), schrift


# ---------------------------------------------------------------- Stoessel
def mache_stoessel(x, y):
    z_spitze = TASTER_H + STOESSEL_LUFT
    z_kragen = INNEN_H - KRAGEN_T - STOESSEL_LUFT
    teil = zyl(x, y, STOESSEL_D_UNTEN, z_spitze, z_kragen + 0.1)
    teil = teil.fuse(zyl(x, y, KRAGEN_D, z_kragen, z_kragen + KRAGEN_T))
    oben = zyl(x, y, STOESSEL_D, z_kragen + KRAGEN_T - 0.1, OBEN + STOESSEL_UEBERSTAND)
    kante = [k for k in oben.Edges
             if abs(k.Vertexes[0].Point.z - (OBEN + STOESSEL_UEBERSTAND)) < 1e-6]
    oben = oben.makeChamfer(0.6, kante)
    return teil.fuse(oben).removeSplitter()


# ---------------------------------------------------------------- Modell der Platine
def mache_platine():
    """Nur zur Kontrolle im FCStd, wird nicht gedruckt."""
    teile = [Part.makeBox(PLATINE_B, PLATINE_L, PLATINE_T, App.Vector(0, 0, -PLATINE_T))]
    teile.append(zyl(*S6_XY, S6_KOERPER_D, 0, INNEN_H))
    teile.append(zyl(*S6_XY, S6_GEWINDE_D, INNEN_H, S6_GEWINDE_ENDE))
    teile.append(zyl(*polar(S6_XY, S6_STIFT_R, S6_STIFT_W), 2.0, INNEN_H - 1, INNEN_H + 2))
    for x, y in TASTER.values():
        teile.append(Part.makeBox(6, 6, TASTER_H, App.Vector(x - 3, y - 3, 0)))
    teile.append(Part.makeBox(KLEMME_X[1] - KLEMME_X[0], KLEMME_Y[1] - KLEMME_Y[0], KLEMME_H,
                              App.Vector(KLEMME_X[0], KLEMME_Y[0], 0)))
    for x, y in KIPP.values():
        teile.append(Part.makeBox(8, 13, 15, App.Vector(x - 4, y - 6.5, INNEN_H - 15)))
    return vereinige(teile)


# ---------------------------------------------------------------- Ausgabe
def main():
    hier = os.path.dirname(os.path.abspath(__file__))
    doc = App.newDocument("Pruefstecker_Gehaeuse")
    deckel, schrift = mache_deckel()
    teile = {"Unterteil": mache_unterteil(), "Deckel": deckel, "Deckel-Schrift": schrift,
             "Stoessel": mache_stoessel(*TASTER["S4"])}
    for name, form in teile.items():
        if not form.isValid():
            raise RuntimeError(name + ": ungueltige Geometrie")
        obj = doc.addObject("Part::Feature", name.replace("-", "_"))
        obj.Shape = form
        pfad = os.path.join(hier, "gehaeuse-%s" % name.lower())
        form.exportStep(pfad + ".step")
        mesh = MeshPart.meshFromShape(Shape=form, LinearDeflection=0.05,
                                      AngularDeflection=0.2)
        mesh.write(pfad + ".stl")
    doc.addObject("Part::Feature", "Stoessel_S5").Shape = mache_stoessel(*TASTER["S5"])
    doc.addObject("Part::Feature", "Platine_Modell").Shape = mache_platine()
    doc.recompute()
    doc.saveAs(os.path.join(hier, "gehaeuse.FCStd"))
    print("Innenhoehe %.2f mm, Gehaeuse %.1f x %.1f x %.1f mm"
          % (INNEN_H, X1 - X0, Y1 - Y0, OBEN - Z_BODEN))


main()
