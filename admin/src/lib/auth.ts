import { ApiError, apiFetch, setApiKey } from "./api";
import type { Role } from "./admin/nav";

/** ผู้ใช้ปัจจุบันจาก GET /v1/auth/me — via = "session" (login) หรือ "api_key" */
export interface MeDto {
  id: number | null;
  name: string;
  email: string | null;
  role: Role | null;
  via: "session" | "api_key";
}

export interface AdminUserDto {
  id: number;
  name: string;
  email: string;
  role: Role;
  disabled: boolean;
  has_password: boolean;
  last_login_at: string | null;
  created_at: string;
}

/** คืน null เมื่อยังไม่ได้ login (401) — ไม่ถือเป็น error */
export async function fetchMe(): Promise<MeDto | null> {
  try {
    return await apiFetch<MeDto>("/v1/auth/me");
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return null;
    throw err;
  }
}

export async function login(email: string, password: string): Promise<MeDto> {
  // login สำเร็จ = ใช้ session นี้เป็นตัวตน จึงล้าง API key ของแท็บออก ไม่ให้ key ทับ session
  setApiKey(null);
  const res = await apiFetch<Omit<MeDto, "via">>("/v1/auth/login", {
    method: "POST",
    json: { email, password },
  });
  return { ...res, via: "session" };
}

export async function logout(): Promise<void> {
  try {
    await apiFetch<void>("/v1/auth/logout", { method: "POST" });
  } finally {
    setApiKey(null);
  }
}

export function changeOwnPassword(currentPassword: string, newPassword: string): Promise<void> {
  return apiFetch<void>("/v1/auth/change-password", {
    method: "POST",
    json: { current_password: currentPassword, new_password: newPassword },
  });
}
