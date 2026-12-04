#!/usr/bin/env bash
# bootstrap-target — เตรียมเซิร์ฟเวอร์ปลายทางให้หน้า "Server Deploy" ใช้งานได้ (รันครั้งเดียวต่อเครื่อง ด้วย root)
#
# ทำอะไรบ้าง
#   1. สร้าง user `deploy` ตั้งรหัสผ่านให้ (ถามตอนรัน) และ user `siteapp` สำหรับรันแอป Next.js
#   2. เปิด PasswordAuthentication เฉพาะ user `deploy` ใน sshd (ส่วนอื่นยังปิดตามค่าเดิม)
#   3. สร้าง /var/www/sites (เจ้าของ deploy) ที่เก็บไฟล์ของทุกไซต์
#   4. ติดตั้ง /usr/local/bin/site-deploy และให้ deploy เรียกด้วย sudo ได้เฉพาะคำสั่งนี้คำสั่งเดียว
#   5. เขียน /etc/site-deploy.conf (path ใบรับรอง TLS ฯลฯ) — ตั้งโดย root เท่านั้น ไม่รับค่าจาก API
#   6. แสดง fingerprint ของ host key เพื่อให้ owner เทียบแล้วกดยืนยันในหน้าเว็บ
#
# วิธีใช้ (บนเซิร์ฟเวอร์ปลายทาง ในโฟลเดอร์ที่มี site-deploy.sh อยู่ข้างๆ) — รันแบบโต้ตอบเพื่อให้ถามรหัสผ่าน
#   sudo ./bootstrap-target.sh \
#        [--tls-cert /etc/ssl/cloudflare/origin.pem --tls-key /etc/ssl/cloudflare/origin.key] \
#        [--node /usr/bin/node]
#
# รหัสผ่านที่ตั้งที่นี่ต้องเอาไปกรอกในหน้า Server Deploy ตอนเพิ่ม Server (อย่างน้อย 12 ตัวอักษร)
# ตัวเลือกอัตโนมัติ: ตั้ง DEPLOY_PASSWORD ใน environment ก่อนรันได้ (จะไม่แสดงบนจอ)

set -euo pipefail

TLS_CERT=""
TLS_KEY=""
NODE_BIN=""

while [ "$#" -gt 0 ]; do
  case "$1" in
    --tls-cert) TLS_CERT="${2:-}"; shift 2 ;;
    --tls-key)  TLS_KEY="${2:-}"; shift 2 ;;
    --node)     NODE_BIN="${2:-}"; shift 2 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done

[ "$(id -u)" -eq 0 ] || { echo "run as root (sudo)" >&2; exit 1; }
if [ -n "$TLS_CERT$TLS_KEY" ]; then
  [ -f "$TLS_CERT" ] && [ -f "$TLS_KEY" ] || { echo "--tls-cert and --tls-key must both exist" >&2; exit 2; }
fi

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
[ -f "$HERE/site-deploy.sh" ] || { echo "site-deploy.sh must be next to this script" >&2; exit 1; }

echo "==> deploy password"
if [ -z "${DEPLOY_PASSWORD:-}" ]; then
  [ -t 0 ] || { echo "no terminal: run interactively or set DEPLOY_PASSWORD" >&2; exit 2; }
  read -rsp "รหัสผ่านใหม่ของ user deploy (อย่างน้อย 12 ตัวอักษร): " DEPLOY_PASSWORD; echo
  read -rsp "ยืนยันรหัสผ่านอีกครั้ง: " DEPLOY_PASSWORD_CONFIRM; echo
  [ "$DEPLOY_PASSWORD" = "$DEPLOY_PASSWORD_CONFIRM" ] || { echo "passwords do not match" >&2; exit 2; }
  unset DEPLOY_PASSWORD_CONFIRM
fi
[ "${#DEPLOY_PASSWORD}" -ge 12 ] || { echo "password must be at least 12 characters" >&2; exit 2; }
case "$DEPLOY_PASSWORD" in *$'\n'*) echo "password must not contain a newline" >&2; exit 2 ;; esac

echo "==> users"
id deploy >/dev/null 2>&1 || useradd --create-home --shell /bin/bash deploy
id siteapp >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin siteapp
# รหัสผ่านส่งผ่าน stdin ของ chpasswd (ไม่อยู่ใน argv ไม่ขึ้น ps)
printf 'deploy:%s\n' "$DEPLOY_PASSWORD" | chpasswd
unset DEPLOY_PASSWORD

echo "==> sshd: อนุญาตรหัสผ่านเฉพาะ user deploy"
SSHD_CONF=/etc/ssh/sshd_config
MARK_BEGIN="# BEGIN site-deploy (bootstrap-target.sh)"
MARK_END="# END site-deploy"
# ต้องต่อท้ายไฟล์หลัก: Match ใน drop-in ที่ Include อยู่ด้านบนจะครอบค่า global ที่ตามมาทั้งหมด
if ! grep -qF "$MARK_BEGIN" "$SSHD_CONF"; then
  cp -a "$SSHD_CONF" "$SSHD_CONF.bak-$(date +%Y%m%d%H%M%S)"
  {
    echo ""
    echo "$MARK_BEGIN"
    echo "Match User deploy"
    echo "    PasswordAuthentication yes"
    echo "$MARK_END"
  } >> "$SSHD_CONF"
fi
sshd -t
EFFECTIVE="$(sshd -T -C user=deploy,host=localhost,addr=127.0.0.1 | awk '$1=="passwordauthentication"{print $2}')"
[ "$EFFECTIVE" = "yes" ] || { echo "sshd still refuses password login for deploy (effective: $EFFECTIVE)" >&2; exit 1; }
systemctl reload ssh 2>/dev/null || systemctl reload sshd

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
