#!/usr/bin/env bash
# migrate-layout — ย้ายโครงสร้าง /var/www/news-intake เดิมไปเป็นแบบ releases/ + shared/ + current
#
# รันบนเซิร์ฟเวอร์ด้วย root เท่านั้น และ "ค่าเริ่มต้นเป็น dry-run" คือแสดงแผนอย่างเดียว ไม่แก้อะไร
#
#   sudo bash migrate-layout.sh --sha <sha-ที่กำลังรันอยู่บน server>           # ดูแผน
#   sudo bash migrate-layout.sh --sha <sha-ที่กำลังรันอยู่บน server> --apply   # ทำจริง
#
# สิ่งที่ --apply ทำ:
#   1. ตรวจว่ามี api/.env, api/dist, admin/dist และ systemd unit ของ service
#   2. คัดลอก api และ admin/dist เดิมไปไว้ที่ releases/<sha> (ไม่ลบของเดิม)
#   3. คัดลอก .env ไปไว้ที่ shared/.env แล้วทำให้ api/.env เดิมเป็น symlink ไปที่ไฟล์นี้
#      (จะได้มีไฟล์ .env ไฟล์เดียว ไม่แยกเป็นสองชุดที่แก้ไม่ตรงกัน)
#   4. สำรอง unit file แล้วแก้ WorkingDirectory ไปที่ current/api
#   5. สำรอง config nginx ที่อ้าง admin/dist แล้วแก้ไปที่ current/admin/dist, nginx -t, reload
#   6. สร้าง symlink current -> releases/<sha>, restart service และตรวจ /health
#   ถ้าขั้น 4-6 ล้มเหลว จะคืนค่า unit, nginx, symlink และ .env กลับสู่สภาพเดิมอัตโนมัติ
#
# ไม่ลบโฟลเดอร์เดิม (api, admin/dist) ให้ลบเองหลังมั่นใจว่าทำงานปกติแล้ว
set -euo pipefail

APP_ROOT="/var/www/news-intake"
SERVICE="news-intake"
SHA=""
APPLY=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --sha) SHA="${2:-}"; shift 2 ;;
    --apply) APPLY=1; shift ;;
    *) echo "ไม่รู้จักพารามิเตอร์: $1" >&2; exit 2 ;;
  esac
done

log() { printf '[migrate %s] %s\n' "$(date '+%F %T')" "$*"; }
die() { log "ERROR: $*"; exit 1; }

[[ "$(id -u)" -eq 0 ]] || die "ต้องรันด้วย root"
[[ "$SHA" =~ ^[0-9a-f]{7,40}$ ]] || die "ต้องระบุ --sha ของเวอร์ชันที่กำลังรันอยู่ (ตรวจได้จาก git log บนเครื่องที่ deploy ล่าสุด)"

API_DIR="$APP_ROOT/api"
ADMIN_DIST="$APP_ROOT/admin/dist"
ENV_OLD="$API_DIR/.env"
SHARED="$APP_ROOT/shared"
RELEASES="$APP_ROOT/releases"
BACKUPS="$APP_ROOT/backups"
REL="$RELEASES/$SHA"
CURRENT="$APP_ROOT/current"
TS="$(date '+%Y%m%d%H%M%S')"

# ---------- ตรวจสภาพปัจจุบัน ----------
[[ -d "$API_DIR" ]] || die "ไม่พบ $API_DIR"
[[ -f "$ENV_OLD" ]] || die "ไม่พบ $ENV_OLD"
[[ -d "$ADMIN_DIST" ]] || die "ไม่พบ $ADMIN_DIST"
[[ -e "$CURRENT" && ! -L "$CURRENT" ]] && die "$CURRENT มีอยู่และไม่ใช่ symlink ตรวจสอบก่อน"
[[ -e "$REL" ]] && die "$REL มีอยู่แล้ว"

UNIT_PATH="$(systemctl show -p FragmentPath --value "$SERVICE")"
WORKDIR="$(systemctl show -p WorkingDirectory --value "$SERVICE")"
PORT="$(grep -E '^PORT=' "$ENV_OLD" | tail -n1 | cut -d= -f2- || true)"
PORT="${PORT:-3000}"
HEALTH_URL="http://127.0.0.1:$PORT/health"

[[ -n "$UNIT_PATH" && -f "$UNIT_PATH" ]] || die "ไม่พบ systemd unit ของ $SERVICE"
[[ "$WORKDIR" == "$API_DIR" ]] || die "WorkingDirectory ของ service คือ '$WORKDIR' ไม่ใช่ $API_DIR จึงไม่ปลอดภัยที่จะย้ายอัตโนมัติ"
[[ "$(grep -c '^WorkingDirectory=' "$UNIT_PATH" || true)" -eq 1 ]] || die "unit file ต้องมี WorkingDirectory= บรรทัดเดียว ตรวจด้วยมือ"

mapfile -t NGINX_FILES < <(grep -rlF "$ADMIN_DIST" /etc/nginx/sites-enabled /etc/nginx/sites-available /etc/nginx/conf.d 2>/dev/null | grep -v '\.bak' || true)
[[ ${#NGINX_FILES[@]} -gt 0 ]] || die "ไม่พบ config nginx ที่อ้าง $ADMIN_DIST"

log "แผนการย้าย (sha=$SHA)"
log "  - คัดลอก $API_DIR -> $REL/api"
log "  - คัดลอก $ADMIN_DIST -> $REL/admin/dist"
log "  - คัดลอก $ENV_OLD -> $SHARED/.env และทำ $ENV_OLD เป็น symlink"
log "  - unit $UNIT_PATH: WorkingDirectory $API_DIR -> $CURRENT/api"
for f in "${NGINX_FILES[@]}"; do
  log "  - nginx $f: $ADMIN_DIST -> $CURRENT/admin/dist"
done
log "  - current -> $REL, restart $SERVICE, ตรวจ $HEALTH_URL"

if [[ $APPLY -eq 0 ]]; then
  log "dry-run: ยังไม่ได้แก้อะไร รันอีกครั้งพร้อม --apply เมื่อพร้อม"
  exit 0
fi

# ---------- ทำจริง ----------
UNIT_BAK="$BACKUPS/unit-$TS.bak"
NGINX_BAK_DIR="$BACKUPS/nginx-$TS"
ENV_OLD_IS_LINK=0
mkdir -p "$RELEASES" "$SHARED" "$BACKUPS" "$NGINX_BAK_DIR"
chmod 700 "$BACKUPS"

rollback() {
  log "กำลังคืนค่าเดิม"
  if [[ -L "$CURRENT" ]]; then rm -f "$CURRENT"; fi
  if [[ -f "$UNIT_BAK" ]]; then cp -a "$UNIT_BAK" "$UNIT_PATH"; fi
  for f in "${NGINX_FILES[@]}"; do
    local bak="$NGINX_BAK_DIR/$(echo "$f" | tr '/' '_')"
    [[ -f "$bak" ]] && cp -a "$bak" "$f"
  done
  if [[ $ENV_OLD_IS_LINK -eq 1 ]]; then
    rm -f "$ENV_OLD"
    cp -a "$SHARED/.env" "$ENV_OLD"
  fi
  systemctl daemon-reload || true
  nginx -t >/dev/null 2>&1 && systemctl reload nginx || log "nginx -t ยังไม่ผ่าน ตรวจด้วยมือ"
  systemctl restart "$SERVICE" || true
  log "คืนค่าเสร็จ ตรวจ $HEALTH_URL ด้วยมือ"
}

on_error() {
  local rc=$?
  log "ล้มเหลว (exit $rc)"
  rollback
  exit "$rc"
}
trap on_error ERR

# 2. สร้าง release จากของเดิม (คัดลอก ไม่ย้าย)
mkdir -p "$REL/admin"
log "คัดลอก api (อาจใช้เวลาเพราะมี node_modules)"
cp -a "$API_DIR" "$REL/api"
cp -a "$ADMIN_DIST" "$REL/admin/dist"

# 3. .env ไฟล์เดียว
cp -a "$ENV_OLD" "$SHARED/.env"
chmod 600 "$SHARED/.env"
rm -f "$ENV_OLD"
ln -s "$SHARED/.env" "$ENV_OLD"
ENV_OLD_IS_LINK=1
ln -sfn "$SHARED/.env" "$REL/api/.env"

# 4. unit file
cp -a "$UNIT_PATH" "$UNIT_BAK"
sed -i "s#^WorkingDirectory=.*#WorkingDirectory=$CURRENT/api#" "$UNIT_PATH"
systemd-analyze verify "$UNIT_PATH" >/dev/null 2>&1 || log "คำเตือน: systemd-analyze verify ไม่ผ่าน ตรวจ unit ด้วยมือ"

# 5. nginx
for f in "${NGINX_FILES[@]}"; do
  cp -a "$f" "$NGINX_BAK_DIR/$(echo "$f" | tr '/' '_')"
  sed -i "s#$ADMIN_DIST#$CURRENT/admin/dist#g" "$f"
done
nginx -t
systemctl reload nginx

# 6. สลับ current และ restart
ln -sfn "$REL" "$CURRENT.new"
mv -Tf "$CURRENT.new" "$CURRENT"
systemctl daemon-reload
systemctl restart "$SERVICE"

ok=0
for _ in $(seq 1 30); do
  if curl -fsS --max-time 3 "$HEALTH_URL" >/dev/null 2>&1; then ok=1; break; fi
  sleep 2
done
[[ $ok -eq 1 ]] || die "health check ไม่ผ่านหลังย้าย"

trap - ERR
log "ย้ายสำเร็จ current -> $REL"
log "โฟลเดอร์เดิม $API_DIR และ $ADMIN_DIST ยังอยู่ ลบเองหลังตรวจแล้วว่าทำงานปกติ"
