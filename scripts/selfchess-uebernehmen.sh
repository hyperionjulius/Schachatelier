#!/bin/sh
# Übernimmt den Server-Stand von SelfChess (state.json + Backups) in Schachatelier.
# Aufruf auf dem Server, nachdem Schachatelier läuft:
#   sh selfchess-uebernehmen.sh [/opt/docker/selfchess/data] [http://localhost:4848]
SRC="${1:-/opt/docker/selfchess/data}"
URL="${2:-http://localhost:4848}"
[ -f "$SRC/state.json" ] || { echo "Keine $SRC/state.json gefunden – nichts zu übernehmen."; exit 1; }
for f in "$SRC"/state.json "$SRC"/backup-*.json; do
  [ -f "$f" ] || continue
  name=$(basename "$f")
  if curl -fsS -X PUT -H 'Content-Type: application/json' --data-binary @"$f" "$URL/sync/$name" >/dev/null; then
    echo "übernommen: $name"
  else
    echo "FEHLER bei $name"; exit 1
  fi
done
echo "Fertig. Geräte gleichen sich beim nächsten Öffnen automatisch ab."
