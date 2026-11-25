#!/usr/bin/env bash
# Run on the Mac: take a fresh backup on the server and bring it here, so that losing the server
# does not lose the data.
#
#   bash deploy/backup-download.sh            into ~/Desktop/kitchen-backups
#   bash deploy/backup-download.sh ~/Folder   somewhere else
#
# The file holds customers' names and phones and everyone's password hashes: keep it private.
# To restore, see scripts/backup.mjs.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
if [ -f "$HERE/deploy/target.env" ] && [ -z "${SERVER:-}" ]; then . "$HERE/deploy/target.env"; fi
: "${SERVER:?Set SERVER, or run deploy/push.sh once}"
: "${KEY:?Set KEY, or run deploy/push.sh once}"
INTO="${1:-$HOME/Desktop/kitchen-backups}"
KEEP=30
mkdir -p "$INTO"
chmod 700 "$INTO"
NAME="kitchen-$(date +%Y-%m-%dT%H-%M-%S).tar.gz"
trap 'rm -f "$INTO/.$NAME"' EXIT
echo "==> Back up on the server"
ssh -i "$KEY" "$SERVER" 'sudo systemctl start kitchen-backup.service && f=$(sudo sh -c "ls -t /var/backups/kitchen/kitchen-*.tar.gz" | head -1) && sudo cat "$f"' > "$INTO/.$NAME"
# A cut-off download must not look like a backup.
tar -tzf "$INTO/.$NAME" > /dev/null
chmod 600 "$INTO/.$NAME"
mv "$INTO/.$NAME" "$INTO/$NAME"
ls -t "$INTO"/kitchen-*.tar.gz | tail -n "+$((KEEP + 1))" | while IFS= read -r old; do rm -f "$old"; done
echo "Done: $INTO/$NAME ($(du -h "$INTO/$NAME" | cut -f1))"
