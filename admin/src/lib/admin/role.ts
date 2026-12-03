import type { Role } from "./nav";

/**
 * แหล่งเดียวของ role ผู้ใช้ปัจจุบัน (สเปก §1 ข้อ 3) — UI อ่านค่าจากที่นี่อย่างเดียว
 * ยังไม่มีระบบ login จึงคืน undefined (= แสดงทุกเมนู/ปุ่ม) เมื่อมีระบบแล้วให้เปลี่ยนเฉพาะไฟล์นี้
 */
export function useCurrentRole(): Role | undefined {
  return undefined;
}
