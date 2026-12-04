#!/usr/bin/env bash
# ทดสอบ site-deploy.sh ใน sandbox (ไม่แตะระบบจริง): ใช้ nginx/systemctl ปลอมและโฟลเดอร์ชั่วคราว
# รัน: bash deploy/target/test-site-deploy.sh   (ต้องเป็น Linux หรือ Git Bash ที่ ln -s ใช้งานได้)
set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPT="$HERE/site-deploy.sh"
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT

mkdir -p "$T/sites" "$T/nginx" "$T/systemd" "$T/bin"
printf '#!/usr/bin/env bash\nexit 0\n' > "$T/bin/nginx"
printf '#!/usr/bin/env bash\nexit 0\n' > "$T/bin/systemctl"
chmod +x "$T/bin/nginx" "$T/bin/systemctl"

export PATH="$T/bin:$PATH"
export SITE_DEPLOY_SITES_ROOT="$T/sites"
export SITE_DEPLOY_CONF="$T/none.conf"
export SITE_DEPLOY_NGINX_DIR="$T/nginx"
export SITE_DEPLOY_SYSTEMD_DIR="$T/systemd"

pass=0
fail=0
check() { # คำอธิบาย คำสั่งที่ต้องสำเร็จ
  local desc=$1; shift
  if "$@" >/dev/null 2>&1; then pass=$((pass + 1)); echo "ok   - $desc"; else fail=$((fail + 1)); echo "FAIL - $desc"; fi
}
check_fails() { # คำอธิบาย คำสั่งที่ต้องล้มเหลว
  local desc=$1; shift
  if "$@" >/dev/null 2>&1; then fail=$((fail + 1)); echo "FAIL - $desc (should have been rejected)"; else pass=$((pass + 1)); echo "ok   - $desc"; fi
}

REL=20261204010203
mkdir -p "$T/sites/demo/releases/$REL"
echo hi > "$T/sites/demo/releases/$REL/index.html"

check       "version"                                   bash "$SCRIPT" version
check_fails "unknown command"                           bash "$SCRIPT" nope
check_fails "bad site name (uppercase)"                 bash "$SCRIPT" activate static Demo "$REL" - -
check_fails "bad site name (path traversal)"            bash "$SCRIPT" activate static ../etc "$REL" - -
check_fails "bad release"                               bash "$SCRIPT" activate static demo 2026-12-04 - -
check_fails "bad domain (injection)"                    bash "$SCRIPT" activate static demo "$REL" 'a.com;rm -rf /' -
check_fails "bad kind"                                  bash "$SCRIPT" activate php demo "$REL" - -
check_fails "nextjs needs a valid port"                 bash "$SCRIPT" activate nextjs demo "$REL" demo.example.com 80
check_fails "missing release dir"                       bash "$SCRIPT" activate static demo 20990101000000 - -
check_fails "discard rejects bad name"                  bash "$SCRIPT" discard '../x' "$REL"

# ส่วนที่ต้องใช้ symlink จริง (Windows/Git Bash ปกติสร้างไม่ได้ จึงข้ามเมื่อไม่รองรับ — ให้รันบน Linux)
ln -s probe-target "$T/probe-link" 2>/dev/null
if [ "$(readlink "$T/probe-link" 2>/dev/null)" = "probe-target" ]; then
  check       "activate static with domain"               bash "$SCRIPT" activate static demo "$REL" demo.example.com -
  check       "current symlink points to release"         test "$(readlink "$T/sites/demo/current")" = "releases/$REL"
  check       "nginx conf written"                        test -f "$T/nginx/site-demo.conf"
  check       "nginx conf has server_name"                grep -q 'server_name demo.example.com;' "$T/nginx/site-demo.conf"
  check       "static uses try_files 404"                 grep -q 'try_files \$uri \$uri/ =404;' "$T/nginx/site-demo.conf"

  REL2=20261204010204
  mkdir -p "$T/sites/demo/releases/$REL2"
  echo v2 > "$T/sites/demo/releases/$REL2/index.html"
  check       "activate spa (second release)"             bash "$SCRIPT" activate spa demo "$REL2" demo.example.com -
  check       "spa falls back to index.html"              grep -q '/index.html;' "$T/nginx/site-demo.conf"
  check_fails "discard refuses active release"            bash "$SCRIPT" discard demo "$REL2"
  check       "rollback to first release"                 bash "$SCRIPT" rollback static demo "$REL"
  check       "current symlink rolled back"               test "$(readlink "$T/sites/demo/current")" = "releases/$REL"
  check       "discard inactive release"                  bash "$SCRIPT" discard demo "$REL2"
  check       "discarded dir is gone"                     test ! -d "$T/sites/demo/releases/$REL2"
else
  echo "SKIP - symlinks are not supported here; activate/rollback checks skipped (run on Linux for the full suite)"
fi

echo
echo "passed: $pass  failed: $fail"
[ "$fail" -eq 0 ]
