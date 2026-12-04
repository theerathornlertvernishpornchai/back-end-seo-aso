#!/usr/bin/env bash
# news-intake-deploy — สลับเวอร์ชัน API + admin บนเซิร์ฟเวอร์ production (SEO-2)
#
# ใช้งาน (รันโดย user ci-deploy ผ่าน sudo เท่านั้น):
#   sudo -n /usr/local/bin/news-intake-deploy <git-sha> /tmp/news-intake-<git-sha>.tar.gz
#
# ติดตั้ง:
#   install -m 0755 -o root -g root deploy/app/deploy.sh /usr/local/bin/news-intake-deploy
#   # /etc/sudoers.d/ci-deploy  (ใช้ visudo -cf ตรวจก่อนบันทึก)
#   ci-deploy ALL=(root) NOPASSWD: /usr/local/bin/news-intake-deploy
#
# โครงสร้างบนเซิร์ฟเวอร์:
#   /var/www/news-intake/
#     releases/<sha>/api/...          โค้ด API ที่ build แล้ว + node_modules + prisma
#     releases/<sha>/admin/dist/...   หน้า admin ที่ build แล้ว
#     shared/.env                     ค่าลับและค่าเฉพาะ server (ไม่อยู่ใน git และไม่ถูกแทนที่ตอน deploy)
#     backups/                        ไฟล์สำรองฐานข้อมูลก่อน migrate
#     current -> releases/<sha>       symlink ที่ systemd และ nginx ชี้มาใช้
#
# ขั้นตอน:
#   ตรวจอินพุต -> แตกไฟล์ -> npm ci -> prisma generate -> สำรองฐานข้อมูล -> migrate deploy
#   -> สลับ current -> restart service -> health check
#   ถ้า health check ไม่ผ่าน จะสลับ current กลับไปเวอร์ชันเดิมและ restart อัตโนมัติ
#
# ข้อจำกัดสำคัญ:
#   - migration ไม่ถูก rollback อัตโนมัติ ดังนั้นต้องเขียน migration แบบเพิ่มอย่างเดียว (additive)
#     เพื่อให้โค้ดเวอร์ชันเก่ายังทำงานกับ schema ใหม่ได้
#   - ต้องย้ายโครงสร้างเดิมครั้งเดียวก่อนใช้ (ดูหัวข้อด้านล่าง)
#
# การย้ายโครงสร้างครั้งแรก (ทำครั้งเดียวโดยคนที่มีสิทธิ์ root):
#   1. mkdir -p /var/www/news-intake/{releases,shared,backups}
#   2. mv /var/www/news-intake/api/.env /var/www/news-intake/shared/.env
#   3. ตั้ง systemd unit ให้ WorkingDirectory=/var/www/news-intake/current/api
#   4. ตั้ง nginx ให้ root ของ admin ชี้ไป /var/www/news-intake/current/admin/dist
#   5. วาง release แรกไว้ที่ releases/<sha-เดิม> แล้วสร้าง symlink current ให้ชี้ไปที่นั่น
#   6. ตั้ง APP_USER ให้ตรงกับ user ที่ systemd ใช้รัน service (ถ้าใช้ root ปล่อยว่างได้)
set -euo pipefail

APP_ROOT="${APP_ROOT:-/var/www/news-intake}"
SERVICE="${SERVICE:-news-intake}"
NODE_BIN_DIR="${NODE_BIN_DIR:-/opt/node20/bin}"
KEEP_RELEASES="${KEEP_RELEASES:-5}"
APP_USER="${APP_USER:-www-data}"

export PATH="$NODE_BIN_DIR:$PATH"

SHA="${1:-}"
BUNDLE="${2:-}"

RELEASES="$APP_ROOT/releases"
SHARED="$APP_ROOT/shared"
BACKUPS="$APP_ROOT/backups"
CURRENT="$APP_ROOT/current"
ENV_FILE="$SHARED/.env"
TARGET="$RELEASES/$SHA"

CREATED_TARGET=0
SWITCHED=0

log() { printf '[deploy %s] %s\n' "$(date '+%F %T')" "$*"; }
die() { log "ERROR: $*"; exit 1; }

on_error() {
  local rc=$?
  log "ล้มเหลว (exit $rc)"
  if [[ $SWITCHED -eq 0 && $CREATED_TARGET -eq 1 && -d "$TARGET" ]]; then
    rm -rf "$TARGET"
    log "ลบ release ที่ยังไม่ได้สลับใช้งาน: $SHA"
  fi
  exit "$rc"
}
trap on_error ERR

env_value() {
  # อ่านค่าจาก .env แบบดิบ (ตัดเครื่องหมายคำพูดหุ้มออก)
  grep -E "^$1=" "$ENV_FILE" | tail -n1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'\$//" || true
}

# ---------- ตรวจอินพุต ----------
[[ "$(id -u)" -eq 0 ]] || die "ต้องรันด้วยสิทธิ์ root (ผ่าน sudo)"
[[ "$SHA" =~ ^[0-9a-f]{7,40}$ ]] || die "sha ไม่ถูกต้อง: '$SHA'"
[[ -f "$BUNDLE" ]] || die "ไม่พบ bundle: $BUNDLE"
[[ -f "$ENV_FILE" ]] || die "ไม่พบ $ENV_FILE (ต้องย้าย .env มาไว้ที่ shared ก่อน)"
[[ ! -e "$TARGET" ]] || die "release $SHA มีอยู่แล้ว ตรวจสอบว่าเคย deploy ไปแล้วหรือไม่"
command -v node >/dev/null || die "ไม่พบ node ใน $NODE_BIN_DIR"
command -v mysqldump >/dev/null || die "ไม่พบ mysqldump บนเซิร์ฟเวอร์"

PREV=""
if [[ -L "$CURRENT" ]]; then
  PREV="$(readlink -f "$CURRENT")"
fi
log "เริ่ม deploy sha=$SHA (เวอร์ชันเดิม: ${PREV:-ไม่มี})"

# ---------- แตกไฟล์และติดตั้ง ----------
mkdir -p "$TARGET"
CREATED_TARGET=1
tar -xzf "$BUNDLE" -C "$TARGET"
[[ -f "$TARGET/api/dist/src/index.js" ]] || die "bundle ไม่มี api/dist/src/index.js"
[[ -f "$TARGET/admin/dist/index.html" ]] || die "bundle ไม่มี admin/dist/index.html"

ln -sfn "$ENV_FILE" "$TARGET/api/.env"

cd "$TARGET/api"
log "npm ci"
npm ci --no-audit --no-fund
log "prisma generate"
npx prisma generate

if [[ -n "$APP_USER" ]]; then
  chown -R "$APP_USER":"$APP_USER" "$TARGET"
fi

# ---------- สำรองฐานข้อมูลก่อน migrate ----------
DATABASE_URL="$(env_value DATABASE_URL)"
[[ -n "$DATABASE_URL" ]] || die "ไม่พบ DATABASE_URL ใน .env"

# แยกค่าการเชื่อมต่อด้วย tab เพื่อให้รหัสผ่านที่มีช่องว่างยังทำงานได้
IFS=$'\t' read -r DB_USER DB_PASS DB_HOST DB_PORT DB_NAME < <(
  node -e '
    const u = new URL(process.argv[1]);
    const d = (s) => decodeURIComponent(s);
    process.stdout.write([d(u.username), d(u.password), u.hostname, u.port || "3306", d(u.pathname.slice(1))].join("\t") + "\n");
  ' "$DATABASE_URL"
)

mkdir -p "$BACKUPS"
chmod 700 "$BACKUPS"
BACKUP_FILE="$BACKUPS/db-${SHA:0:12}-$(date '+%Y%m%d%H%M%S').sql.gz"
log "สำรองฐานข้อมูลไปที่ $BACKUP_FILE"
# รหัสผ่านส่งผ่าน MYSQL_PWD เพื่อไม่ให้โผล่ใน process list
MYSQL_PWD="$DB_PASS" mysqldump \
  --host="$DB_HOST" --port="$DB_PORT" --user="$DB_USER" \
  --single-transaction --routines --triggers \
  "$DB_NAME" | gzip -9 > "$BACKUP_FILE"
chmod 600 "$BACKUP_FILE"
[[ -s "$BACKUP_FILE" ]] || die "ไฟล์สำรองว่างเปล่า ยกเลิก deploy"

# ---------- migrate ----------
log "prisma migrate deploy"
npx prisma migrate deploy

# ---------- สลับเวอร์ชัน ----------
log "สลับ current -> releases/$SHA"
ln -sfn "$TARGET" "$CURRENT.new"
mv -Tf "$CURRENT.new" "$CURRENT"
SWITCHED=1

PORT="$(env_value PORT)"
PORT="${PORT:-3000}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:$PORT/health}"

wait_healthy() {
  local i
  for i in $(seq 1 30); do
    if curl -fsS --max-time 3 "$HEALTH_URL" >/dev/null 2>&1; then
      return 0
    fi
    sleep 2
  done
  return 1
}

log "restart $SERVICE และตรวจ $HEALTH_URL"
systemctl restart "$SERVICE"
if ! wait_healthy; then
  log "health check ไม่ผ่าน กำลังย้อนกลับ"
  if [[ -n "$PREV" && -d "$PREV" ]]; then
    ln -sfn "$PREV" "$CURRENT.rollback"
    mv -Tf "$CURRENT.rollback" "$CURRENT"
    systemctl restart "$SERVICE"
    if wait_healthy; then
      log "ย้อนกลับไปเวอร์ชันเดิมสำเร็จ (ฐานข้อมูลไม่ได้ย้อนกลับ สำรองไว้ที่ $BACKUP_FILE)"
    else
      log "ย้อนกลับแล้วยัง health check ไม่ผ่าน ต้องตรวจสอบด้วยมือทันที"
    fi
  else
    log "ไม่มีเวอร์ชันเดิมให้ย้อนกลับ ต้องตรวจสอบด้วยมือทันที"
  fi
  exit 1
fi

# ---------- เก็บกวาด release เก่า (ไม่แตะ current และเวอร์ชันก่อนหน้า) ----------
log "เก็บกวาด release เก่า (เก็บไว้ $KEEP_RELEASES เวอร์ชันล่าสุด)"
mapfile -t OLD < <(ls -1dt "$RELEASES"/*/ 2>/dev/null | sed 's:/$::' | tail -n +"$((KEEP_RELEASES + 1))")
for dir in "${OLD[@]}"; do
  resolved="$(readlink -f "$dir")"
  if [[ "$resolved" != "$(readlink -f "$CURRENT")" && "$resolved" != "$PREV" ]]; then
    rm -rf "$resolved"
    log "ลบ $resolved"
  fi
done

log "deploy สำเร็จ sha=$SHA"
