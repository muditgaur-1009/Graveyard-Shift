#!/bin/bash
# Runs the crew and brings it back by itself if it dies, with no person involved.
# Keeps the Mac awake until the night ends.
cd "$(dirname "$0")/.." || exit 1
[ "$(uname)" = Darwin ] && caffeinate -dimsu -w $$ &
while true; do
  node --env-file-if-exists=.env src/night-manager.ts && exit 0
  sleep 3
done
