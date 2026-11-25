#!/usr/bin/env bash
# Runs on the server, sent by push.sh. Safe to run again.
set -euo pipefail
: "${DOMAIN:?}"
NODE_VERSION=24.22.1

if ! command -v caddy >/dev/null; then
  sudo apt-get update -qq
  sudo apt-get install -y -qq debian-keyring debian-archive-keyring apt-transport-https curl gnupg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | sudo gpg --yes --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt | sudo tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  sudo apt-get update -qq
  sudo apt-get install -y -qq caddy
fi

if [ "$(/opt/kitchen/node/bin/node -v 2>/dev/null || true)" != "v$NODE_VERSION" ]; then
  case "$(uname -m)" in x86_64) ARCH=x64 ;; aarch64) ARCH=arm64 ;; *) echo "Unknown processor"; exit 1 ;; esac
  FILE="node-v$NODE_VERSION-linux-$ARCH.tar.xz"
  WORK="$(mktemp -d)"
  curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/$FILE" -o "$WORK/$FILE"
  curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/SHASUMS256.txt" -o "$WORK/SHASUMS256.txt"
  (cd "$WORK" && grep " $FILE\$" SHASUMS256.txt | sha256sum -c -)
  sudo mkdir -p /opt/kitchen/node
  sudo tar -xJf "$WORK/$FILE" -C /opt/kitchen/node --strip-components=1
  rm -rf "$WORK"
fi

id kitchen >/dev/null 2>&1 || sudo useradd --system --home-dir /var/lib/kitchen --shell /usr/sbin/nologin kitchen
sudo install -d -o kitchen -g kitchen -m 700 /var/lib/kitchen /var/lib/kitchen/data /var/backups/kitchen

# 1 GB machines need somewhere to put idle memory.
if [ "$(free -m | awk '/^Mem:/{print $2}')" -lt 1800 ] && ! swapon --show | grep -q .; then
  sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile >/dev/null && sudo swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

# Settings the owner may edit are only written once.
if [ ! -f /etc/kitchen.env ]; then
  printf 'KS_ACCOUNTS=1\nAI_SERVER_URL=\nAI_SERVER_TOKEN=\n' | sudo tee /etc/kitchen.env >/dev/null
fi
sudo chmod 600 /etc/kitchen.env

sudo tee /etc/systemd/system/kitchen.service >/dev/null <<UNIT
[Unit]
Description=Kitchen Studio
After=network-online.target
Wants=network-online.target

[Service]
User=kitchen
Group=kitchen
WorkingDirectory=/opt/kitchen/app
EnvironmentFile=/etc/kitchen.env
Environment=NODE_ENV=production HOSTNAME=127.0.0.1 PORT=3002
Environment=PASCAL_DATA_DIR=/var/lib/kitchen/data PASCAL_PUBLIC_URL=https://$DOMAIN
ExecStart=/opt/kitchen/node/bin/node --max-old-space-size=700 apps/editor/server.js
Restart=always
RestartSec=3
# Open live-update streams never end by themselves; without this an update waits for them, and the site is down.
TimeoutStopSec=6
UMask=0077
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictSUIDSGID=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
CapabilityBoundingSet=
ReadWritePaths=/var/lib/kitchen

[Install]
WantedBy=multi-user.target
UNIT

sudo tee /etc/systemd/system/kitchen-backup.service >/dev/null <<UNIT
[Unit]
Description=Kitchen Studio backup

[Service]
Type=oneshot
User=kitchen
Group=kitchen
UMask=0077
ExecStart=/opt/kitchen/node/bin/node /opt/kitchen/tools/backup.mjs /var/lib/kitchen/data /var/backups/kitchen 14
UNIT
sudo tee /etc/systemd/system/kitchen-backup.timer >/dev/null <<UNIT
[Unit]
Description=Kitchen Studio backup every night

[Timer]
OnCalendar=*-*-* 22:30:00 UTC
Persistent=true

[Install]
WantedBy=timers.target
UNIT

# Shops and people from the command line: sudo kitchen-accounts list
sudo tee /usr/local/bin/kitchen-accounts >/dev/null <<UNIT
#!/bin/sh
exec sudo -u kitchen env PASCAL_DATA_DIR=/var/lib/kitchen/data PASCAL_PUBLIC_URL=https://$DOMAIN /opt/kitchen/node/bin/node /opt/kitchen/tools/accounts.mjs "\$@"
UNIT
sudo chmod 755 /usr/local/bin/kitchen-accounts

# Far from the server a connection needs many round trips to get up to speed; this shortens that.
sudo modprobe tcp_bbr 2>/dev/null || true
printf 'net.core.default_qdisc=fq\nnet.ipv4.tcp_congestion_control=bbr\nnet.ipv4.tcp_slow_start_after_idle=0\nnet.ipv4.tcp_notsent_lowat=131072\n' | sudo tee /etc/sysctl.d/60-kitchen.conf >/dev/null
sudo sysctl -q -p /etc/sysctl.d/60-kitchen.conf || true

sudo mkdir -p /etc/caddy/sites
[ -f /etc/caddy/sites/kitchen.caddy ] && sudo cp /etc/caddy/sites/kitchen.caddy /tmp/kitchen.caddy.before
sudo tee /etc/caddy/sites/kitchen.caddy >/dev/null <<CADDY
$DOMAIN {
	encode zstd gzip
	request_body {
		max_size 60MB
	}
	header {
		Strict-Transport-Security "max-age=31536000"
		X-Content-Type-Options nosniff
		Referrer-Policy same-origin
		X-Frame-Options SAMEORIGIN
		-Server
	}
	@static {
		path /_next/static/* /decoders/* /fonts/* /icons/* /items/* /material/* /oidn/*
		file {
			root /opt/kitchen/app/static
			try_files {path}
		}
	}
	handle @static {
		root * /opt/kitchen/app/static
		@hashed path /_next/static/*
		header @hashed Cache-Control "public, max-age=31536000, immutable"
		@named not path /_next/static/*
		header @named Cache-Control "public, max-age=2592000"
		file_server {
			precompressed br
		}
	}
	handle {
		reverse_proxy 127.0.0.1:3002 {
			# Live updates of a project are one long answer.
			flush_interval -1
		}
	}
}
CADDY
grep -q '^import /etc/caddy/sites/\*\.caddy' /etc/caddy/Caddyfile || printf '\nimport /etc/caddy/sites/*.caddy\n' | sudo tee -a /etc/caddy/Caddyfile >/dev/null
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null

# The new version goes beside the old one and takes its place in one step; a bad one is put back.
sudo rm -rf /opt/kitchen/app.next
sudo mkdir -p /opt/kitchen/app.next /opt/kitchen/tools
sudo tar -xzf /tmp/kitchen-app.tar.gz -C /opt/kitchen/app.next
sudo tar -xzf /tmp/kitchen-tools.tar.gz -C /opt/kitchen/tools
sudo chown -R root:root /opt/kitchen/app.next /opt/kitchen/tools
sudo chmod -R a+rX /opt/kitchen/app.next /opt/kitchen/tools
[ -f /var/lib/kitchen/data/accounts.json ] && sudo systemctl start kitchen-backup.service || true
sudo rm -rf /opt/kitchen/app.old
[ -d /opt/kitchen/app ] && sudo mv /opt/kitchen/app /opt/kitchen/app.old
sudo mv /opt/kitchen/app.next /opt/kitchen/app
# A page opened before the update still asks for the old files for a while.
[ -d /opt/kitchen/app.old/apps/editor/.next/static ] && (cd /opt/kitchen/app.old/apps/editor/.next/static && sudo find . -type f -mtime -3 -exec cp -n --parents -p {} /opt/kitchen/app/apps/editor/.next/static/ \; 2>/dev/null) || true
sudo systemctl daemon-reload
sudo systemctl enable --now kitchen-backup.timer >/dev/null 2>&1
sudo systemctl enable kitchen >/dev/null 2>&1
sudo systemctl restart kitchen
for _ in $(seq 1 40); do
  curl -fs -o /dev/null http://127.0.0.1:3002/api/health && OK=1 && break
  sleep 1
done
if [ -z "${OK:-}" ]; then
  echo "The new version did not start:"; sudo journalctl -u kitchen -n 30 --no-pager
  if [ -d /opt/kitchen/app.old ]; then
    sudo rm -rf /opt/kitchen/app && sudo mv /opt/kitchen/app.old /opt/kitchen/app && sudo systemctl restart kitchen
    echo "The previous version is running again."
  fi
  exit 1
fi
sudo systemctl reload caddy
# Nothing is served if the static rules are wrong, so one file is really fetched; if it fails the old rules come back.
FILE="$(cd /opt/kitchen/app/static/_next/static/chunks && ls ./*.js.br | head -1 | sed 's#^\./##; s#\.br$##')"
sleep 2
if ! curl -fsk -o /dev/null --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/_next/static/chunks/$FILE" || ! curl -fsk -o /dev/null --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/api/health"; then
  echo "The web server rules did not work; the previous ones are back."
  if [ -f /tmp/kitchen.caddy.before ]; then sudo cp /tmp/kitchen.caddy.before /etc/caddy/sites/kitchen.caddy && sudo systemctl reload caddy; fi
fi
rm -f /tmp/kitchen.caddy.before
rm -f /tmp/kitchen-app.tar.gz /tmp/kitchen-tools.tar.gz
echo "Running: https://$DOMAIN"
