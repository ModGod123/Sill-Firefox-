#!/bin/sh
# Start the Windows build, or fetch its latest result: scripts/ci.sh start | status | shots <dir>
R=repos/ModGod123/Sill-Firefox-
case "$1" in
  start) gh api -X POST $R/actions/workflows/windows.yml/dispatches -f ref=main && echo started ;;
  status) gh api $R/commits/${2:-main}/check-runs --jq '.check_runs[]|[.name,.status,.conclusion]|@tsv'; gh api $R/releases --jq 'sort_by(.published_at)|last|.html_url,.body' | tr -d '\r' ;;
  shots) id=$(gh api $R/releases --jq 'sort_by(.published_at)|last|.assets[]|select(.name=="test-results.zip").id'); mkdir -p "$2"; gh api -H 'Accept: application/octet-stream' $R/releases/assets/$id > "$2/r.zip" && unzip -oq "$2/r.zip" -d "$2" && ls "$2" ;;
esac
