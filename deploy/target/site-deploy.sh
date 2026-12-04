#!/usr/bin/env bash
# site-deploy — ตัวช่วยฝั่งเซิร์ฟเวอร์ปลายทางสำหรับหน้า "Server Deploy" ของ news-intake
#
# ติดตั้งเป็น /usr/local/bin/site-deploy (เจ้าของ root, 0755) โดย bootstrap-target.sh
# user `deploy` เรียกผ่าน `sudo -n /usr/local/bin/site-deploy <คำสั่ง> ...` ได้ทางเดียวเท่านั้น
# ทุกอาร์กิวเมนต์ถูกตรวจรูปแบบในสคริปต์นี้ซ้ำ (ไม่เชื่อค่าที่ส่งมา)
#
# คำสั่ง:
#   version
#   activate <static|spa|nextjs> <ชื่อไซต์> <release> <โดเมน|-> <port|->
#   rollback <static|spa|nextjs> <ชื่อไซต์> <release>
#   discard  <ชื่อไซต์> <release>        ลบ release ที่อัปโหลดแล้วแต่ไม่ได้เปิดใช้
#   status   <static|spa|nextjs> <ชื่อไซต์>   พิมพ์ deployed= release= vhost= service= (อ่านอย่างเดียว)
#   remove   <static|spa|nextjs> <ชื่อไซต์>   ลบไซต์ทั้งหมด: vhost nginx, systemd unit, ไฟล์ทุก release (ทำซ้ำได้)

set -euo pipefail
umask 022

VERSION="2"
SITES_ROOT="${SITE_DEPLOY_SITES_ROOT:-/var/www/sites}"
CONF_FILE="${SITE_DEPLOY_CONF:-/etc/site-deploy.conf}"
NGINX_DIR="${SITE_DEPLOY_NGINX_DIR:-/etc/nginx/conf.d}"
SYSTEMD_DIR="${SITE_DEPLOY_SYSTEMD_DIR:-/etc/systemd/system}"
APP_USER="${SITE_DEPLOY_APP_USER:-siteapp}"
KEEP_RELEASES=5

TLS_CERT=""
TLS_KEY=""
NODE_BIN=""
# shellcheck disable=SC1090
if [ -f "$CONF_FILE" ]; then . "$CONF_FILE"; fi

die() { echo "error: $*" >&2; exit 1; }

valid_kind()    { [[ "$1" == "static" || "$1" == "spa" || "$1" == "nextjs" ]]; }
valid_slug()    { [[ "$1" =~ ^[a-z0-9][a-z0-9-]{0,39}$ ]]; }
valid_release() { [[ "$1" =~ ^[0-9]{14}$ ]]; }
valid_domain()  {
  [[ "$1" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$ ]] && [ "${#1}" -le 253 ]
}
valid_port()    { [[ "$1" =~ ^[0-9]{4,5}$ ]] && [ "$1" -ge 1024 ] && [ "$1" -le 65535 ]; }

site_dir() { printf '%s/%s' "$SITES_ROOT" "$1"; }

nginx_listen() {
  if [ -n "$TLS_CERT" ] && [ -n "$TLS_KEY" ]; then
    printf '    listen 443 ssl;\n    listen [::]:443 ssl;\n'
    printf '    ssl_certificate %s;\n    ssl_certificate_key %s;\n' "$TLS_CERT" "$TLS_KEY"
  fi
  printf '    listen 80;\n    listen [::]:80;\n'
}

write_nginx_conf() { # kind name domain port
  local kind=$1 name=$2 domain=$3 port=$4
  local conf="$NGINX_DIR/site-$name.conf"
  local root; root="$(site_dir "$name")/current"
  {
    printf '# จัดการโดย site-deploy — อย่าแก้ด้วยมือ (จะถูกเขียนทับเมื่อ deploy)\n'
    printf 'server {\n'
    nginx_listen
    printf '    server_name %s;\n' "$domain"
    printf '    add_header X-Content-Type-Options nosniff always;\n'
    printf '    location ~ /\\. { deny all; }\n'
    case "$kind" in
      static)
        printf '    root %s;\n    index index.html;\n' "$root"
        printf '    location / { try_files $uri $uri/ =404; }\n'
        ;;
      spa)
        printf '    root %s;\n    index index.html;\n' "$root"
        printf '    location / { try_files $uri $uri/ /index.html; }\n'
        ;;
      nextjs)
        printf '    location / {\n'
        printf '        proxy_pass http://127.0.0.1:%s;\n' "$port"
        printf '        proxy_http_version 1.1;\n'
        printf '        proxy_set_header Host $host;\n'
        printf '        proxy_set_header X-Real-IP $remote_addr;\n'
        printf '        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n'
        printf '        proxy_set_header X-Forwarded-Proto $scheme;\n'
        printf '        proxy_set_header Upgrade $http_upgrade;\n'
        printf '        proxy_set_header Connection "upgrade";\n'
        printf '    }\n'
        ;;
    esac
    printf '}\n'
  } > "$conf.new"
  mv -f "$conf.new" "$conf"
}

write_unit() { # name port
  local name=$1 port=$2
  local dir; dir="$(site_dir "$name")"
  local node="${NODE_BIN:-$(command -v node || true)}"
  [ -n "$node" ] && [ -x "$node" ] || die "node is not installed on this server (set NODE_BIN in $CONF_FILE)"
  cat > "$SYSTEMD_DIR/site-$name.service" <<EOF
# จัดการโดย site-deploy — อย่าแก้ด้วยมือ
[Unit]
Description=Next.js site $name
After=network.target

[Service]
Type=simple
User=$APP_USER
WorkingDirectory=$dir/current
Environment=NODE_ENV=production
Environment=PORT=$port
Environment=HOSTNAME=127.0.0.1
ExecStart=$node server.js
Restart=always
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ProtectHome=true

[Install]
WantedBy=multi-user.target
EOF
}

point_current() { # name release
  local dir; dir="$(site_dir "$1")"
  ln -sfn "releases/$2" "$dir/current.tmp"
  mv -Tf "$dir/current.tmp" "$dir/current"
}

reload_nginx() {
  nginx -t >/dev/null 2>&1 || return 1
  systemctl reload nginx
}

prune_releases() { # name
  local dir; dir="$(site_dir "$1")"
  local current=""
  if [ -L "$dir/current" ]; then current="$(basename "$(readlink "$dir/current")")"; fi
  local count=0 r
  while IFS= read -r r; do
    count=$((count + 1))
    if [ "$count" -le "$KEEP_RELEASES" ]; then continue; fi
    if [ "$r" = "$current" ]; then continue; fi
    rm -rf -- "${dir:?}/releases/$r"
  done < <(find "$dir/releases" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | grep -E '^[0-9]{14}$' | sort -r)
}

cmd_version() { echo "site-deploy $VERSION"; }

cmd_activate() {
  [ "$#" -eq 5 ] || die "usage: activate <kind> <name> <release> <domain|-> <port|->"
  local kind=$1 name=$2 release=$3 domain=$4 port=$5
  valid_kind "$kind" || die "invalid kind"
  valid_slug "$name" || die "invalid site name"
  valid_release "$release" || die "invalid release"
  if [ "$domain" != "-" ]; then valid_domain "$domain" || die "invalid domain"; fi
  if [ "$kind" = "nextjs" ]; then
    valid_port "$port" || die "invalid port"
  fi

  local dir; dir="$(site_dir "$name")"
  [ -d "$dir/releases/$release" ] || die "release $release was not uploaded"

  local prev=""
  if [ -L "$dir/current" ]; then prev="$(basename "$(readlink "$dir/current")")"; fi
  local conf="$NGINX_DIR/site-$name.conf"
  local had_conf=0
  if [ -f "$conf" ]; then cp -a "$conf" "$conf.prev"; had_conf=1; fi

  revert() {
    if [ -n "$prev" ]; then point_current "$name" "$prev"; else rm -f "$dir/current"; fi
    if [ "$had_conf" -eq 1 ]; then mv -f "$conf.prev" "$conf"; else rm -f "$conf" "$conf.new"; fi
    reload_nginx || true
    if [ "$kind" = "nextjs" ] && [ -n "$prev" ]; then systemctl restart "site-$name" || true; fi
  }

  if [ "$kind" = "nextjs" ]; then
    chown -R "$APP_USER:$APP_USER" "$dir/releases/$release"
  fi

  point_current "$name" "$release"

  if [ "$domain" != "-" ]; then
    write_nginx_conf "$kind" "$name" "$domain" "$port"
    if ! reload_nginx; then
      revert
      die "nginx config test failed; previous version restored"
    fi
  fi
  rm -f "$conf.prev"

  if [ "$kind" = "nextjs" ]; then
    write_unit "$name" "$port"
    systemctl daemon-reload
    systemctl enable "site-$name" >/dev/null 2>&1 || true
    systemctl restart "site-$name"
    sleep 3
    if ! systemctl is-active --quiet "site-$name"; then
      journalctl -u "site-$name" -n 15 --no-pager >&2 || true
      revert
      die "service site-$name failed to start; previous version restored"
    fi
  fi

  prune_releases "$name"
  echo "activated $name release $release"
}

cmd_rollback() {
  [ "$#" -eq 3 ] || die "usage: rollback <kind> <name> <release>"
  local kind=$1 name=$2 release=$3
  valid_kind "$kind" || die "invalid kind"
  valid_slug "$name" || die "invalid site name"
  valid_release "$release" || die "invalid release"
  local dir; dir="$(site_dir "$name")"
  [ -d "$dir/releases/$release" ] || die "release $release no longer exists on this server"
  if [ "$kind" = "nextjs" ]; then
    chown -R "$APP_USER:$APP_USER" "$dir/releases/$release"
  fi
  point_current "$name" "$release"
  if [ "$kind" = "nextjs" ]; then
    systemctl restart "site-$name"
    sleep 3
    systemctl is-active --quiet "site-$name" || die "service site-$name failed to start after rollback"
  fi
  echo "rolled back $name to release $release"
}

cmd_discard() {
  [ "$#" -eq 2 ] || die "usage: discard <name> <release>"
  local name=$1 release=$2
  valid_slug "$name" || die "invalid site name"
  valid_release "$release" || die "invalid release"
  local dir; dir="$(site_dir "$name")"
  if [ -L "$dir/current" ] && [ "$(basename "$(readlink "$dir/current")")" = "$release" ]; then
    die "refusing to discard the active release"
  fi
  rm -rf -- "${dir:?}/releases/$release"
  echo "discarded $name release $release"
}

cmd_status() {
  [ "$#" -eq 2 ] || die "usage: status <kind> <name>"
  local kind=$1 name=$2
  valid_kind "$kind" || die "invalid kind"
  valid_slug "$name" || die "invalid site name"
  local dir; dir="$(site_dir "$name")"
  local release="none"
  if [ -L "$dir/current" ]; then release="$(basename "$(readlink "$dir/current")")"; fi
  if [ "$release" = "none" ]; then echo "deployed=no"; else echo "deployed=yes"; fi
  echo "release=$release"
  if [ -f "$NGINX_DIR/site-$name.conf" ]; then echo "vhost=yes"; else echo "vhost=no"; fi
  if [ "$kind" = "nextjs" ]; then
    local state; state="$(systemctl is-active "site-$name" 2>/dev/null || true)"
    echo "service=${state:-unknown}"
  else
    echo "service=n/a"
  fi
}

# ลบไซต์ทั้งหมด ทำซ้ำได้ (ไม่มีอะไรให้ลบ = สำเร็จ) เพื่อให้ลองใหม่ได้ถ้าครั้งก่อนหยุดกลางทาง
# ลำดับ: nginx ก่อน (ตรวจ config ผ่านจึงไปต่อ) → service → ไฟล์ — ถ้า nginx เสียจะคืน config เดิมและไม่ลบอะไรเพิ่ม
cmd_remove() {
  [ "$#" -eq 2 ] || die "usage: remove <kind> <name>"
  local kind=$1 name=$2
  valid_kind "$kind" || die "invalid kind"
  valid_slug "$name" || die "invalid site name"
  local dir; dir="$(site_dir "$name")"
  [ ! -L "$dir" ] || die "refusing to remove: $dir is a symlink"

  local conf="$NGINX_DIR/site-$name.conf"
  if [ -f "$conf" ]; then
    mv -f "$conf" "$conf.removed"
    if ! reload_nginx; then
      mv -f "$conf.removed" "$conf"
      die "nginx config test failed after removing the vhost; nothing was removed"
    fi
    rm -f "$conf.removed"
  fi
  rm -f "$conf.new" "$conf.prev"

  local unit="$SYSTEMD_DIR/site-$name.service"
  if [ -f "$unit" ]; then
    systemctl stop "site-$name" >/dev/null 2>&1 || true
    systemctl disable "site-$name" >/dev/null 2>&1 || true
    rm -f "$unit"
    systemctl daemon-reload
  fi

  if [ -d "$dir" ]; then rm -rf -- "${dir:?}"; fi
  echo "removed $name"
}

case "${1:-}" in
  version)  cmd_version ;;
  activate) shift; cmd_activate "$@" ;;
  rollback) shift; cmd_rollback "$@" ;;
  discard)  shift; cmd_discard "$@" ;;
  status)   shift; cmd_status "$@" ;;
  remove)   shift; cmd_remove "$@" ;;
  *) die "unknown command (use: version | activate | rollback | discard | status | remove)" ;;
esac
