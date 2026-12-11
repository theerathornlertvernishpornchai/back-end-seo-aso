import {
  Activity,
  BookOpen,
  Bot,
  ClipboardCheck,
  Gamepad2,
  History,
  Image,
  Inbox,
  KeyRound,
  LayoutDashboard,
  Megaphone,
  Newspaper,
  PlugZap,
  Rocket,
  ScrollText,
  Settings,
  Tags,
  TriangleAlert,
  Users,
  Webhook,
  type LucideIcon,
} from "lucide-react";

/** บทบาทตามสเปก §4.1 — ข้อเสนอ ⚑ OPEN (ยังไม่มีระบบ login จึงยังไม่ใช้ค่านี้ตัดสินสิทธิ์จริง) */
export type Role = "owner" | "admin" | "editor" | "viewer";
export const ALL_ROLES: Role[] = ["owner", "admin", "editor", "viewer"];

export type BadgeKey = "rawPending" | "reviewQueue" | "failed" | "webhookFailures";
export type BadgeTone = "info" | "warning" | "danger";

export interface NavItem {
  /** ใช้เป็น i18n key: nav.item.<key> */
  key: string;
  href: string;
  icon: LucideIcon;
  badge?: { key: BadgeKey; tone: BadgeTone };
  /** true = active เฉพาะเมื่อ path ตรงเป๊ะ (เช่น Dashboard) */
  exact?: boolean;
}

export interface NavGroup {
  /** ใช้เป็น i18n key: nav.group.<key> */
  key: string;
  items: NavItem[];
}

/** เมนู 5 กลุ่ม 17 หน้า (สเปก §4.2) */
export const NAV: NavGroup[] = [
  {
    key: "overview",
    items: [{ key: "dashboard", href: "/admin", icon: LayoutDashboard, exact: true }],
  },
  {
    key: "intake",
    items: [
      { key: "rawItems", href: "/admin/raw-items", icon: Inbox, badge: { key: "rawPending", tone: "info" } },
      { key: "ingestion", href: "/admin/ingestion", icon: History },
      { key: "sources", href: "/admin/sources", icon: Bot },
      { key: "failed", href: "/admin/failed", icon: TriangleAlert, badge: { key: "failed", tone: "danger" } },
    ],
  },
  {
    key: "editorial",
    items: [
      { key: "storiesReview", href: "/admin/stories/review", icon: ClipboardCheck, badge: { key: "reviewQueue", tone: "warning" } },
      { key: "stories", href: "/admin/stories", icon: Newspaper },
      { key: "categories", href: "/admin/categories", icon: Tags },
      { key: "images", href: "/admin/images", icon: Image },
    ],
  },
  {
    key: "distribution",
    items: [
      { key: "consumers", href: "/admin/consumers", icon: PlugZap },
      { key: "webhooks", href: "/admin/webhooks", icon: Webhook, badge: { key: "webhookFailures", tone: "danger" } },
      { key: "games", href: "/admin/games", icon: Gamepad2 },
      { key: "ads", href: "/admin/ads", icon: Megaphone },
      { key: "apiDocs", href: "/admin/api-docs", icon: BookOpen },
    ],
  },
  {
    key: "system",
    items: [
      { key: "apiKeys", href: "/admin/api-keys", icon: KeyRound },
      { key: "settings", href: "/admin/settings", icon: Settings },
      { key: "users", href: "/admin/users", icon: Users },
      { key: "auditLogs", href: "/admin/audit-logs", icon: ScrollText },
      { key: "health", href: "/admin/health", icon: Activity },
      { key: "deploy", href: "/admin/deploy", icon: Rocket },
    ],
  },
];

/**
 * การมองเห็นเมนูตามบทบาท (สเปก §4.3) — UI-only เพื่อความสะดวก ไม่ใช่การควบคุมสิทธิ์
 * แก้ที่ไฟล์นี้ที่เดียว
 */
export const NAV_VISIBILITY: Record<string, Role[]> = {
  dashboard: ALL_ROLES,
  rawItems: ALL_ROLES,
  ingestion: ALL_ROLES,
  failed: ALL_ROLES,
  storiesReview: ALL_ROLES,
  stories: ALL_ROLES,
  categories: ALL_ROLES,
  images: ["owner", "admin", "editor"],
  sources: ["owner", "admin"],
  consumers: ["owner", "admin"],
  games: ["owner", "admin", "editor"],
  health: ["owner", "admin"],
  webhooks: ["owner", "admin", "viewer"],
  apiDocs: ["owner", "admin", "editor"],
  auditLogs: ["owner", "admin", "editor"],
  settings: ["owner", "admin"],
  users: ["owner", "admin"],
  apiKeys: ["owner"],
  deploy: ["owner", "admin"],
};

/** role เป็น undefined (ยังไม่มีระบบ login) = แสดงทุกเมนู */
export function canSeeNavItem(role: Role | undefined, itemKey: string): boolean {
  if (!role) return true;
  return (NAV_VISIBILITY[itemKey] ?? ALL_ROLES).includes(role);
}

/** longest-prefix match (สเปก §4.2): /admin/stories/review/1 ต้อง active ที่ "คิวตรวจ" */
export function findActiveHref(pathname: string): string | null {
  const hrefs = NAV.flatMap((g) => g.items).map((i) => ({ href: i.href, exact: !!i.exact }));
  let best: string | null = null;
  for (const { href, exact } of hrefs) {
    const match = exact ? pathname === href : pathname === href || pathname.startsWith(href + "/");
    if (match && (!best || href.length > best.length)) best = href;
  }
  return best;
}
