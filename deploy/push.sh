#!/usr/bin/env bash
# Run on the Mac: build, upload, and (re)start Kitchen Studio on a server over HTTPS.
#
#   SERVER=ubuntu@1.2.3.4 KEY=~/Downloads/key.pem bash deploy/push.sh     first time
#   bash deploy/push.sh                                                   updates
#
# DOMAIN is kitchen.<ip>.sslip.io unless you set your own. The server needs ports 80 and 443 open.
# Works beside other sites on the same Caddy: it only writes /etc/caddy/sites/kitchen.caddy.
set -euo pipefail
# The real folder, not the way it was reached: through a symlink (kitchen-studio -> kitchen-studio.nosync)
# a copy of "$REPO" is a copy of the link, and work meant for the copy would be done here.
HERE="$(cd -P "$(dirname "$0")/.." && pwd -P)"
[ "$(uname)" = "Darwin" ] || { echo "This script runs on the Mac."; exit 1; }
if [ -f "$HERE/deploy/target.env" ] && [ -z "${SERVER:-}" ]; then . "$HERE/deploy/target.env"; fi
: "${SERVER:?Set SERVER, e.g. SERVER=ubuntu@1.2.3.4}"
: "${KEY:?Set KEY, e.g. KEY=~/Downloads/key.pem}"
IP="${SERVER#*@}"
DOMAIN="${DOMAIN:-kitchen.${IP//./-}.sslip.io}"

# Nothing goes to the server that does not pass its own checks. SKIP_CHECK=1 for an emergency.
[ -n "${SKIP_CHECK:-}" ] || bash "$HERE/scripts/check.sh"
bash "$HERE/deploy/build.sh"
echo "==> Upload to $SERVER"
scp -q -i "$KEY" -o StrictHostKeyChecking=accept-new "$HERE/deploy/out/kitchen-app.tar.gz" "$HERE/deploy/out/kitchen-tools.tar.gz" "$SERVER:/tmp/"
echo "==> Set up and start"
ssh -i "$KEY" "$SERVER" "DOMAIN='$DOMAIN' bash -s" < "$HERE/deploy/server-setup.sh"
printf 'SERVER=%q\nKEY=%q\nDOMAIN=%q\n' "$SERVER" "$KEY" "$DOMAIN" > "$HERE/deploy/target.env"
# What is live must be what was just built, not what was there before.
BUILT="$(cat "$HERE/deploy/out/BUILD")"
LIVE=""
for _ in 1 2 3 4 5 6 7 8 9 10; do
  LIVE="$(curl -fsS -m 10 "https://$DOMAIN/api/health" 2>/dev/null | sed -n 's/.*"build":"\([^"]*\)".*/\1/p')"
  [ "$LIVE" = "$BUILT" ] && break
  sleep 3
done
if [ "$LIVE" = "$BUILT" ]; then echo "==> Live: $LIVE"; else echo "!! The site answers with build '${LIVE:-none}', not '$BUILT'. The old version may still be running."; fi
cat <<NEXT

Done: https://$DOMAIN   (the first visit can take half a minute while Caddy gets the certificate)

The first administrator, once:
  ssh -i $KEY $SERVER sudo kitchen-accounts admin you@example.com
It prints a link. Open it and set your own password, then add shops at https://$DOMAIN/admin
NEXT
