import type { Role } from "./nav";

/**
 * ตาราง action → บทบาทขั้นต่ำ (สเปก §4.3) — UI-only
 * ปุ่มที่ทำไม่ได้จะถูกซ่อนหรือ disable เท่านั้น การตรวจสิทธิ์จริงอยู่ที่ API
 */
const RANK: Record<Role, number> = { viewer: 0, editor: 1, admin: 2, owner: 3 };

const MIN_ROLE: Record<string, Role> = {
  "story.edit": "editor",
  "story.approve": "editor",
  "story.reject": "editor",
  "story.publish": "editor",
  "story.unpublish": "editor",
  "raw.delete": "admin",
  "failed.retry": "admin",
  "webhook.retry": "admin",
  "category.create": "admin",
  "category.update": "admin",
  "category.delete": "admin",
  "agent.create": "admin",
  "consumer.create": "admin",
  "consumer.set_categories": "admin",
  "subscription.create": "admin",
  "api_key.manage": "owner",
  "user.manage": "owner",
  "settings.edit": "admin",
  "game.edit": "editor",
  "game.publish": "admin",
  "ads.edit": "editor",
  "ads.delete": "admin",
  "deploy.run": "admin",
  "deploy.target": "owner",
};

/** role เป็น undefined = อนุญาต (ยังไม่มีระบบบทบาท) */
export function can(role: Role | undefined, action: keyof typeof MIN_ROLE | string): boolean {
  if (!role) return true;
  const min = MIN_ROLE[action];
  if (!min) return true;
  return RANK[role] >= RANK[min];
}

export function minRoleLabel(action: string): Role | null {
  return MIN_ROLE[action] ?? null;
}
