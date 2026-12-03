import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { CountPill, cx } from "../ui";
import { NAV, canSeeNavItem, findActiveHref, type BadgeKey } from "../../lib/admin/nav";
import { useCurrentRole } from "../../lib/admin/role";
import { useNavCounts } from "../../lib/queries";

const STORAGE_KEY = "admin.sidebar";

/** ค่าเริ่มต้น (สเปก §3): ≥1280 กางเต็ม, 1024–1279 ย่อเป็น icon rail — จำค่าที่ผู้ใช้เลือกไว้ */
export function useSidebarCollapsed() {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "collapsed" || saved === "expanded") return saved === "collapsed";
    return window.innerWidth >= 1024 && window.innerWidth < 1280;
  });
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, collapsed ? "collapsed" : "expanded");
  }, [collapsed]);
  return [collapsed, setCollapsed] as const;
}

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapsed: () => void;
  /** ใช้กับ drawer บนมือถือ */
  mobile?: boolean;
  onNavigate?: () => void;
  onClose?: () => void;
}

export function Sidebar({ collapsed, onToggleCollapsed, mobile = false, onNavigate, onClose }: SidebarProps) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const role = useCurrentRole();
  const counts = useNavCounts();
  const activeHref = findActiveHref(pathname);
  const isCollapsed = !mobile && collapsed;

  const countFor = (key: BadgeKey): number | null => {
    const v = counts.data?.[key];
    return typeof v === "number" ? v : null;
  };

  return (
    <nav
      aria-label={t("nav.mainMenu")}
      className={cx(
        "flex h-full flex-col border-r border-border bg-surface",
        mobile ? "w-[min(288px,85vw)]" : cx("sticky top-0 h-screen transition-[width] duration-200", isCollapsed ? "w-18" : "w-64"),
      )}
    >
      <div className="flex h-16 items-center justify-between gap-2 border-b border-border px-4">
        {!isCollapsed && (
          <div className="min-w-0">
            <p className="truncate font-semibold">{t("app.name")}</p>
            <p className="truncate text-xs text-muted">{t("app.subtitle")}</p>
          </div>
        )}
        {mobile ? (
          <button type="button" onClick={onClose} aria-label={t("nav.closeMenu")} className="inline-flex size-9 items-center justify-center rounded-md hover:bg-surface-2">
            <X className="size-4" aria-hidden />
          </button>
        ) : (
          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-expanded={!isCollapsed}
            aria-label={isCollapsed ? t("nav.expand") : t("nav.collapse")}
            className="inline-flex size-9 items-center justify-center rounded-md hover:bg-surface-2"
          >
            {isCollapsed ? <PanelLeftOpen className="size-4" aria-hidden /> : <PanelLeftClose className="size-4" aria-hidden />}
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-3">
        {NAV.map((group) => {
          const items = group.items.filter((i) => canSeeNavItem(role, i.key));
          if (items.length === 0) return null;
          return (
            <div key={group.key} className="mb-4">
              {isCollapsed ? (
                <div className="mx-3 mb-2 border-t border-border" aria-hidden />
              ) : (
                <p className="px-3 pb-1.5 text-[11px] font-semibold tracking-wider text-muted uppercase">{t(`nav.group.${group.key}`)}</p>
              )}
              <ul className="flex flex-col gap-0.5">
                {items.map((item) => {
                  const active = activeHref === item.href;
                  const Icon = item.icon;
                  const label = t(`nav.item.${item.key}`);
                  const count = item.badge ? countFor(item.badge.key) : null;
                  return (
                    <li key={item.key}>
                      <Link
                        to={item.href}
                        onClick={onNavigate}
                        aria-current={active ? "page" : undefined}
                        title={isCollapsed ? label : undefined}
                        className={cx(
                          "relative flex h-10 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors duration-150",
                          active ? "bg-primary-soft font-semibold text-primary" : "text-text hover:bg-surface-2",
                          isCollapsed && "justify-center px-0",
                        )}
                      >
                        {active && <span aria-hidden className="absolute top-2 bottom-2 left-0 w-[3px] rounded-r bg-primary" />}
                        <Icon className="size-5 shrink-0" aria-hidden />
                        {isCollapsed ? (
                          <span className="sr-only">{label}</span>
                        ) : (
                          <>
                            <span className="min-w-0 flex-1 truncate">{label}</span>
                            {item.badge && count !== null && <CountPill value={count} tone={item.badge.tone} />}
                          </>
                        )}
                        {isCollapsed && item.badge && count !== null && count > 0 && (
                          <span aria-hidden className="absolute top-2 right-2 size-2 rounded-full bg-danger" />
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
    </nav>
  );
}
