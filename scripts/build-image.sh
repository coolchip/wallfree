#!/bin/sh
# SPDX-License-Identifier: Apache-2.0
# Abbild fuer die Steuerung bauen und ablegen:
#   scripts/build-image.sh [--keep N] [--f437]
# Baut pristine fuer ev_cc_ac1/stm32f207xx (mit --f437 fuer ev_cc_ac1/stm32f437xx), prueft den Anhang mit der Pruefsumme, legt das Abbild ab und
# loescht aeltere: Die N neuesten bleiben (Default 3), veroeffentlichte immer. Name: build/wallfree-f207-<VERSION>.bin, wenn
# der Stand sauber ist und das Tag v<VERSION> auf ihn zeigt (Veroeffentlichung), sonst
# build/wallfree-f207-<VERSION>-<commit>[-dirty].bin; mit --f437 beginnt der Name mit wallfree-f437-. Jedes geloeschte laesst sich aus seinem Commit
# neu bauen (git worktree add ... <commit>; dann dieses Skript dort).
set -e
REPO=$(cd "$(dirname "$0")/.." && pwd)
KEEP=3
SOC=stm32f207xx
NAME=wallfree-f207
OUT=$REPO/build/ev_cc_ac1
while [ $# -gt 0 ]; do
	case $1 in
	--keep) KEEP=$2; shift 2 ;;
	--f437) SOC=stm32f437xx; NAME=wallfree-f437; OUT=$REPO/build/ev_cc_ac1_f437; shift ;;
	*) echo "Unbekannte Option: $1"; exit 1 ;;
	esac
done
mkdir -p "$REPO/build"
VERSION=$(head -n 1 "$REPO/VERSION")
if [ -n "$(git -C "$REPO" status --porcelain --untracked-files=no)" ]; then
	echo "Hinweis: Arbeitsstand nicht committet, Bauzeichen endet auf -dirty"
fi
TAGGED=$(git -C "$REPO" rev-parse -q --verify "refs/tags/v$VERSION^{commit}" || true)
case $VERSION in
*-dev) ;;
*)
	if [ -n "$TAGGED" ] && [ "$TAGGED" != "$(git -C "$REPO" rev-parse HEAD)" ]; then
		echo "Hinweis: v$VERSION ist schon veroeffentlicht; VERSION auf die naechste -dev setzen"
	fi
	;;
esac
. "$HOME/zephyrproject/.venv/bin/activate"
(cd "$HOME/zephyrproject/zephyr" &&
	west build -p always -b "ev_cc_ac1/$SOC" "$REPO/app" -d "$OUT" >"$OUT.log" 2>&1) ||
	{ echo "Bauen fehlgeschlagen (Log: $OUT.log)"; exit 1; }
TAG=$(grep -a -o 'WALLFREE-IMAGE:[0-9A-Za-z.+-]*' "$OUT/zephyr/zephyr.bin" | head -1 | cut -d: -f2)
case $TAG in
"$VERSION+"*) ;;
*) echo "Kennung im Abbild ($TAG) passt nicht zu VERSION $VERSION"; exit 1 ;;
esac
BUILD=${TAG#*+}
SOCTAG=$(grep -a -o 'WALLFREE-SOC:[0-9a-z]*' "$OUT/zephyr/zephyr.bin" | head -1 | cut -d: -f2)
[ "$SOCTAG" = "${SOC%xx}" ] || { echo "Ausfuehrung im Abbild ($SOCTAG) passt nicht zu $SOC"; exit 1; }
if [ "$TAGGED" = "$(git -C "$REPO" rev-parse HEAD)" ] && [ "${BUILD%-dirty}" = "$BUILD" ]; then
	DST=$REPO/build/$NAME-$VERSION.bin
else
	DST=$REPO/build/$NAME-$VERSION-$BUILD.bin
fi
cp "$OUT/zephyr/zephyr.bin" "$DST"
python3 -I "$REPO/scripts/image-trailer.py" --check "$DST"
grep -A2 "Memory region" "$OUT.log" | tail -2
# Aufraeumen: Abbilder eines nicht committeten Stands (-dirty) ausser dem gerade gebauten
# immer; von den committeten die KEEP neuesten behalten (nach Aenderungszeit);
# veroeffentlichte (wallfree-f207|f437-<Major>.<Minor>.bin) nie; jede Ausfuehrung fuer sich
for f in "$REPO"/build/"$NAME"-[0-9]*-dirty.bin; do
	if [ -e "$f" ] && [ "$f" != "$DST" ]; then
		rm -f "$f"
		echo "geloescht: $(basename "$f")"
	fi
done
ls -t "$REPO"/build/"$NAME"-[0-9]*.bin | grep -v -- '-dirty\.bin$' |
	grep -v -E "/$NAME-[0-9]+\.[0-9]+\.bin\$" | tail -n +"$((KEEP + 1))" |
	while read -r f; do
		rm -f "$f"
		echo "geloescht: $(basename "$f")"
	done
