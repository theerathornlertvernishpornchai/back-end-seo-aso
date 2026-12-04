#!/usr/bin/env bash
# bootstrap-target — เตรียมเซิร์ฟเวอร์ปลายทางให้หน้า "Server Deploy" ใช้งานได้ (รันครั้งเดียวต่อเครื่อง ด้วย root)
#
# ทำอะไรบ้าง
#   1. สร้าง user `deploy` (ไม่มีรหัสผ่าน เข้าด้วย SSH key เท่านั้น) และ user `siteapp` สำหรับรันแอป Next.js
#   2. สร้าง /var/www/sites (เจ้าของ deploy) ที่เก็บไฟล์ของทุกไซต์
#   3. ติดตั้ง /usr/local/bin/site-deploy และให้ deploy เรียกด้วย sudo ได้เฉพาะคำสั่งนี้คำสั่งเดียว
#   4. เขียน /etc/site-deploy.conf (path ใบรับรอง TLS ฯลฯ) — ตั้งโดย root เท่านั้น ไม่รับค่าจาก API
#   5. แสดง fingerprint ของ host key เพื่อให้ owner เทียบแล้วกดยืนยันในหน้าเว็บ
#
# วิธีใช้ (บนเซิร์ฟเวอร์ปลายทาง ในโฟลเดอร์ที่มี site-deploy.sh อยู่ข้างๆ)
#   sudo ./bootstrap-target.sh --pubkey "ssh-ed25519 AAAA... news-intake-deploy" \
#        [--tls-cert /etc/ssl/cloudflare/origin.pem --tls-key /etc/ssl/cloudflare/origin.key] \
#        [--node /usr/bin/node]
#
# หา public key จากไหน: สร้างคู่กุญแจบนเครื่องของคุณด้วย `ssh-keygen -t ed25519 -f deploy_key -N ""`
# ใส่เนื้อไฟล์ deploy_key.pub ที่ --pubkey และเอา deploy_key (private) ไปวางในหน้าเว็บตอนเพิ่ม Server แล้วลบไฟล์ทิ้ง

set -euo pipefail

PUBKEY=""
TLS_CERT=""
TLS_KEY=""
NODE_BIN=""

while [ "$#" -gt 0 ]; do
  case "$1" in
    --pubkey)   PUBKEY="${2:-}"; shift 2 ;;
    --tls-cert) TLS_CERT="${2:-}"; shift 2 ;;
    --tls-key)  TLS_KEY="${2:-}"; shift 2 ;;
    --node)     NODE_BIN="${2:-}"; shift 2 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done

[ "$(id -u)" -eq 0 ] || { echo "run as root (sudo)" >&2; exit 1; }
[ -n "$PUBKEY" ] || { echo "--pubkey is required" >&2; exit 2; }
case "$PUBKEY" in
  ssh-ed25519\ *|ssh-rsa\ *|ecdsa-sha2-*\ *) ;;
  *) echo "--pubkey must be a single OpenSSH public key line" >&2; exit 2 ;;
esac
if [ -n "$TLS_CERT$TLS_KEY" ]; then
  [ -f "$TLS_CERT" ] && [ -f "$TLS_KEY" ] || { echo "--tls-cert and --tls-key must both exist" >&2; exit 2; }
fi

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
[ -f "$HERE/site-deploy.sh" ] || { echo "site-deploy.sh must be next to this script" >&2; exit 1; }

echo "==> users"
id deploy >/dev/null 2>&1 || useradd --create-home --shell /bin/bash deploy
id siteapp >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin siteapp
passwd -l deploy >/dev/null 2>&1 || true

echo "==> authorized key"
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
printf 'no-agent-forwarding,no-port-forwarding,no-X11-forwarding,no-pty %s\n' "$PUBKEY" > /home/deploy/.ssh/authorized_keys
chown deploy:deploy /home/deploy/.ssh/authorized_keys
chmod 600 /home/deploy/.ssh/authorized_keys

echo "==> sites root"
install -d -m 755 -o deploy -g deploy /var/www/sites

echo "==> helper"
install -m 755 -o root -g root "$HERE/site-deploy.sh" /usr/local/bin/site-deploy

echo "==> sudoers"
TMP_SUDOERS="$(mktemp)"
echo 'deploy ALL=(root) NOPASSWD: /usr/local/bin/site-deploy' > "$TMP_SUDOERS"
visudo -cf "$TMP_SUDOERS" >/dev/null
install -m 440 -o root -g root "$TMP_SUDOERS" /etc/sudoers.d/site-deploy
rm -f "$TMP_SUDOERS"

echo "==> /etc/site-deploy.conf"
{
  echo "# เขียนโดย bootstrap-target.sh — แก้เฉพาะ root"
  echo "TLS_CERT=\"$TLS_CERT\""
  echo "TLS_KEY=\"$TLS_KEY\""
  echo "NODE_BIN=\"$NODE_BIN\""
} > /etc/site-deploy.conf
chmod 644 /etc/site-deploy.conf

echo "==> checks"
command -v nginx >/dev/null 2>&1 || echo "WARNING: nginx is not installed (needed to serve sites)"
if [ -d /etc/nginx ] && ! grep -Rqs 'conf.d/\*.conf' /etc/nginx/nginx.conf; then
  echo "WARNING: /etc/nginx/nginx.conf does not include conf.d/*.conf — add: include /etc/nginx/conf.d/*.conf;"
fi
command -v node >/dev/null 2>&1 || [ -n "$NODE_BIN" ] || echo "NOTE: node is not installed — only needed for Next.js sites"

echo
echo "==> host key fingerprints (เทียบกับค่าที่หน้าเว็บแสดงตอนทดสอบการเชื่อมต่อ ก่อนกดยืนยัน)"
for f in /etc/ssh/ssh_host_ed25519_key.pub /etc/ssh/ssh_host_ecdsa_key.pub /etc/ssh/ssh_host_rsa_key.pub; do
  [ -f "$f" ] && ssh-keygen -lf "$f"
done
echo
echo "done."
