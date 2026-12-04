import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { Bell, KeyRound, LogOut, Menu, Moon, Search, Sun, UserRound } from "lucide-react";
import { cx } from "../ui";
import { NAV, canSeeNavItem, type NavItem } from "../../lib/admin/nav";
import { useCurrentRole } from "../../lib/admin/role";
import { useHasApiKey, useHealth, useMe, useNavCounts } from "../../lib/queries";
import { logout } from "../../lib/auth";
import { ApiKeyDialog, useApiKeyDialogEvent } from "./ApiKeyDialog";
import { ChangePasswordDialog } from "./ChangePasswordDialog";

interface TopbarProps {
  onOpenMenu: () => void;
}

export function Topbar({ onOpenMenu }: TopbarProps) {
  const { t } = useTranslation();
  return (
    <header className="sticky top-0 z-40 flex h-16 items-center gap-3 border-b border-border bg-surface px-4 lg:px-6">
      <button
        type="button"
        onClick={onOpenMenu}
        className="inline-flex size-9 items-center justify-center rounded-md hover:bg-surface-2 lg:hidden"
        aria-label={t("nav.openMenu")}
      >
        <Menu className="size-5" aria-hidden />
      </button>
      <Breadcrumb />
      <div className="ml-auto flex items-center gap-2">
        <SearchBox />
        <HealthPill />
        <NotificationBell />
        <ThemeToggle />
        <UserMenu />
      </div>
    </header>
  );
}

function Breadcrumb() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const parts: { label: string; href?: string }[] = [];
  const found = NAV.flatMap((g) => g.items.map((i) => ({ g, i }))).find(({ i }) =>
    i.exact ? pathname === i.href : pathname === i.href || pathname.startsWith(i.href + "/"),
  );
  if (found) {
    parts.push({ label: t(`nav.group.${found.g.key}`) });
    parts.push({ label: t(`nav.item.${found.i.key}`), href: found.i.href });
  } else {
    parts.push({ label: t("state.notFound.title") });
  }
  return (
    <nav aria-label="breadcrumb" className="hidden min-w-0 items-center gap-2 text-sm text-muted md:flex">
      {parts.map((p, idx) => (
        <span key={idx} className="flex min-w-0 items-center gap-2">
          {idx > 0 && <span aria-hidden>/</span>}
          {p.href && idx === parts.length - 1 ? (
            <Link to={p.href} className="truncate font-medium text-text hover:underline">
              {p.label}
            </Link>
          ) : (
            <span className="truncate">{p.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}

/** ⌘K: ค้นหาเมนูทั้ง 17 หน้า (story/raw item ค้นยังไม่มี endpoint) */
function SearchBox() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const role = useCurrentRole();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        ref.current?.focus();
        setOpen(true);
      }
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const results = useMemo(() => {
    const items = NAV.flatMap((g) => g.items).filter((i) => canSeeNavItem(role, i.key));
    const needle = q.trim().toLowerCase();
    if (!needle) return [] as NavItem[];
    return items.filter((i) => t(`nav.item.${i.key}`).toLowerCase().includes(needle)).slice(0, 8);
  }, [q, role, t]);

  return (
    <div className="relative hidden w-[360px] lg:block">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
      <input
        ref={ref}
        type="search"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && results[0]) {
            navigate(results[0].href);
            setQ("");
            setOpen(false);
          }
        }}
        placeholder={t("topbar.search.placeholder")}
        aria-label={t("topbar.search.placeholder")}
        className="h-9 w-full rounded-md border border-border bg-surface-2 pr-12 pl-9 text-sm placeholder:text-muted"
      />
      <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border border-border px-1.5 text-[11px] text-muted">
        {t("topbar.search.shortcut")}
      </kbd>
      {open && results.length > 0 && (
        <ul className="absolute top-11 left-0 right-0 z-50 max-h-80 overflow-y-auto rounded-lg border border-border bg-surface p-1 shadow-pop">
          {results.map((r) => (
            <li key={r.key}>
              <Link
                to={r.href}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setQ("");
                  setOpen(false);
                }}
                className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-surface-2"
              >
                <r.icon className="size-4 text-muted" aria-hidden />
                {t(`nav.item.${r.key}`)}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** health pill: ok=เขียว, down=แดง, ไม่ตอบ=เทา (ห้ามแสดงเป็นเขียว) — สเปก §5 */
function HealthPill() {
  const { t } = useTranslation();
  const health = useHealth();
  const status = health.isError || health.data === null || health.data === undefined ? "unknown" : health.data.status === "ok" ? "ok" : "down";
  const cfg = {
    ok: { dot: "bg-success", label: t("topbar.health.ok") },
    down: { dot: "bg-danger", label: t("topbar.health.down") },
    unknown: { dot: "bg-muted", label: t("topbar.health.unknown") },
  }[status];
  return (
    <Link
      to="/admin/health"
      aria-label={`${t("topbar.health.label")}: ${cfg.label}`}
      className="hidden items-center gap-2 rounded-full border border-border px-3 py-1 text-xs font-medium hover:bg-surface-2 sm:inline-flex"
    >
      <span className={cx("size-2 rounded-full", cfg.dot)} aria-hidden />
      {cfg.label}
    </Link>
  );
}

/** การแจ้งเตือน: จุดแดงเมื่อ webhook ล้มเหลว (ตัวแจ้งเตือนเต็มรูปแบบรอ endpoint) */
function NotificationBell() {
  const { t } = useTranslation();
  const counts = useNavCounts();
  const failures = counts.data?.webhookFailures ?? 0;
  return (
    <Link
      to="/admin/webhooks?tab=deliveries&status=failed"
      aria-label={t("topbar.notifications")}
      className="relative inline-flex size-9 items-center justify-center rounded-md hover:bg-surface-2"
    >
      <Bell className="size-5" aria-hidden />
      {failures > 0 && <span aria-hidden className="absolute top-1.5 right-1.5 size-2 rounded-full bg-danger" />}
    </Link>
  );
}

function ThemeToggle() {
  const { t } = useTranslation();
  const [dark, setDark] = useState<boolean>(() => document.documentElement.classList.contains("dark"));
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("admin.theme", dark ? "dark" : "light");
  }, [dark]);
  const Icon = dark ? Sun : Moon;
  return (
    <button
      type="button"
      onClick={() => setDark((d) => !d)}
      aria-label={t("topbar.theme.toggle")}
      title={dark ? t("topbar.theme.light") : t("topbar.theme.dark")}
      className="inline-flex size-9 items-center justify-center rounded-md hover:bg-surface-2"
    >
      <Icon className="size-5" aria-hidden />
    </button>
  );
}

function UserMenu() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [keyDialog, setKeyDialog] = useState(false);
  const [passwordDialog, setPasswordDialog] = useState(false);
  const hasKey = useHasApiKey();
  const me = useMe();
  const user = me.data ?? null;
  useApiKeyDialogEvent(() => setKeyDialog(true));

  const signOut = async () => {
    setOpen(false);
    try {
      await logout();
    } catch {
      // ออกจากระบบฝั่งเบราว์เซอร์ต่อได้แม้เรียก API ไม่สำเร็จ (cookie หมดอายุเองภายใน 12 ชม.)
    }
    qc.clear();
    qc.setQueryData(["me"], null);
    navigate("/admin/login", { replace: true });
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("topbar.user.menu")}
        className="inline-flex size-9 items-center justify-center rounded-full border border-border bg-surface-2"
      >
        <UserRound className="size-4" aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-11 z-50 w-64 rounded-lg border border-border bg-surface p-2 shadow-pop">
          <div className="px-3 py-2">
            <p className="text-sm font-medium">{user?.name ?? t("app.name")}</p>
            {user?.email && <p className="text-xs text-muted">{user.email}</p>}
            <span className="mt-1 inline-block rounded-full bg-surface-2 px-2 py-0.5 text-xs text-muted">
              {user?.role ? t(`auth.roles.${user.role}`) : t("topbar.user.role")}
            </span>
            <p className={cx("mt-2 flex items-center gap-1.5 text-xs", hasKey ? "text-success" : "text-warning")}>
              <KeyRound className="size-3.5" aria-hidden />
              {hasKey ? t("topbar.apiKeySet") : t("topbar.apiKeyNotSet")}
            </p>
          </div>
          {user?.via === "session" && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                setPasswordDialog(true);
              }}
              className="w-full rounded-md px-3 py-2 text-left text-sm hover:bg-surface-2"
            >
              {t("auth.changePassword.menu")}
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              setKeyDialog(true);
            }}
            className="w-full rounded-md px-3 py-2 text-left text-sm hover:bg-surface-2"
          >
            {t("topbar.user.apiKey")}
          </button>
          {(user || hasKey) && (
            <button
              type="button"
              role="menuitem"
              onClick={() => void signOut()}
              className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-danger hover:bg-surface-2"
            >
              <LogOut className="size-4" aria-hidden />
              {t("topbar.user.signOut")}
            </button>
          )}
        </div>
      )}
      <ApiKeyDialog open={keyDialog} onClose={() => setKeyDialog(false)} />
      {passwordDialog && <ChangePasswordDialog onClose={() => setPasswordDialog(false)} />}
    </div>
  );
}
