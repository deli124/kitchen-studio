#!/usr/bin/env bash
# Run on the Mac, once: save the Aydana console from its server to this Mac, switch it off, and put
# Kitchen Studio on that server. Nothing of Aydana's is deleted here.
#
#   bash deploy/replace-aydana.sh            server 3.65.33.24
#   bash deploy/replace-aydana.sh 1.2.3.4    after giving it another address
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
IP="${1:-3.65.33.24}"
SERVER="ubuntu@$IP"
KEY="${KEY:-$HOME/Downloads/ayidana.pem}"
OLD="${OLD:-/home/ubuntu/aydana}"
BACKUP="${BACKUP:-$HOME/Desktop/aydana-backup-$(date +%Y%m%d-%H%M%S).tar.gz}"
[ -f "$KEY" ] || { echo "找不到密钥：${KEY}。用 KEY=路径 bash deploy/replace-aydana.sh 再试。"; exit 1; }
run() { ssh -n -i "$KEY" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 "$SERVER" "$@"; }

echo "==> 1/4 检查服务器 $IP"
# Another machine behind a wrong address must never be touched.
run "test -f '$OLD/server/web.py'" || { echo "连不上，或者这台不是 ayidana（没有 $OLD/server/web.py）。什么都没有改。"; exit 1; }
FREE="$(run "df -Pm / | awk 'NR==2{print \$4}'")"
[ "$FREE" -ge 3500 ] || { echo "磁盘只剩 ${FREE} MB，至少要 3500 MB。什么都没有改。"; exit 1; }
echo "    剩余磁盘 ${FREE} MB"

echo "==> 2/4 停下 Aydana 控制台，备份到这台 Mac"
WAS_ON="$(run "systemctl is-enabled aydana-web 2>/dev/null || true")"
DONE=
restore() {
  local code=$?
  if [ -z "$DONE" ]; then
    echo "没有完成，把 Aydana 控制台重新打开。"
    [ "$WAS_ON" = enabled ] && run "sudo systemctl enable --now aydana-web" || true
  fi
  exit "$code"
}
trap restore EXIT
# Stopped first, so the database is whole.
run "sudo systemctl stop aydana-web 2>/dev/null || true"
umask 077
run "T=\$(mktemp -d) && (crontab -l > \$T/crontab.txt 2>/dev/null || true) && (cp /etc/systemd/system/aydana-web.service \$T/ 2>/dev/null || true) && sudo tar -czf - --exclude=.venv --exclude=__pycache__ -C '$(dirname "$OLD")' '$(basename "$OLD")' -C \$T . ; R=\$?; rm -rf \$T; exit \$R" > "$BACKUP"
LIST="$(tar -tzf "$BACKUP")"
NAME="$(basename "$OLD")"
echo "$LIST" | grep -q "^$NAME/server/web.py$" || { echo "备份不完整。"; exit 1; }
for file in settings.json data.db; do
  ON_SERVER="$(run "sudo test -e '$OLD/server/$file' && echo yes || echo no")"
  IN_BACKUP="$(echo "$LIST" | grep -c "^$NAME/server/$file$" || true)"
  [ "$ON_SERVER" = no ] || [ "$IN_BACKUP" -ge 1 ] || { echo "备份里缺 ${file}。"; exit 1; }
  echo "    ${file}：$([ "$ON_SERVER" = yes ] && echo 已备份 || echo 服务器上没有)"
done
echo "    备份：${BACKUP}（$(echo "$LIST" | wc -l | tr -d ' ') 个文件，含密钥，别发给别人）"

echo "==> 3/4 确认"
echo "    接下来 Aydana 控制台会停用（http://$IP:8000 打不开），服务器改跑厨房软件。"
printf "    输入 yes 继续："
read -r ANSWER
[ "$ANSWER" = yes ] || { echo "已取消。"; exit 1; }
run "sudo systemctl disable aydana-web >/dev/null 2>&1 || true"

echo "==> 4/4 安装厨房软件"
SERVER="$SERVER" KEY="$KEY" bash "${PUSH:-$HERE/deploy/push.sh}"
DONE=1
cat <<NEXT

Aydana 的旧文件还在服务器 ${OLD}，已停用。
确认厨房软件正常、备份也能打开之后，再删（删了不能恢复，只剩 Mac 上的备份）：
  ssh -i $KEY ubuntu@$IP 'sudo rm -rf $OLD /etc/systemd/system/aydana-web.service && sudo systemctl daemon-reload'
想改回 Aydana：
  ssh -i $KEY ubuntu@$IP 'sudo systemctl enable --now aydana-web'
NEXT
