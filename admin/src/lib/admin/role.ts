import type { Role } from "./nav";
import { useMe } from "../queries";

/**
 * แหล่งเดียวของ role ผู้ใช้ปัจจุบัน (สเปก §1 ข้อ 3) — UI อ่านค่าจากที่นี่อย่างเดียว
 * ค่ามาจาก GET /v1/auth/me (ของจริงอยู่ที่ API) ระหว่างยังโหลดหรือยังไม่ login คืน undefined
 * (= แสดงทุกเมนูชั่วคราว; API ตรวจสิทธิ์จริงอยู่แล้ว)
 */
export function useCurrentRole(): Role | undefined {
  const me = useMe();
  return me.data?.role ?? undefined;
}