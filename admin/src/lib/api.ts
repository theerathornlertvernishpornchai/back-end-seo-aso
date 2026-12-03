/**
 * Client สำหรับ API (proxy ผ่าน Vite ที่ /v1 /health /storage)
 *
 * API key ของแอดมินเก็บใน sessionStorage ของแท็บนี้เท่านั้น ไม่เก็บใน localStorage/URL/cache
 * (ตามหลักที่สเปกกำหนดให้ key ไม่หลุดออกจากหน้า) การตรวจสิทธิ์จริงอยู่ที่ API ทั้งหมด
 */
const API_KEY_STORAGE = "admin.apiKey";

export function getApiKey(): string | null {
  return sessionStorage.getItem(API_KEY_STORAGE);
}

export function setApiKey(key: string | null): void {
  if (key && key.trim()) sessionStorage.setItem(API_KEY_STORAGE, key.trim());
  else sessionStorage.removeItem(API_KEY_STORAGE);
  window.dispatchEvent(new Event("admin:apikey"));
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
    public requestId?: string | null,
  ) {
    super(message);
  }
}

export async function apiFetch<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  const key = getApiKey();
  if (key) headers.set("X-API-Key", key);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(init.json);
  }

  let res: Response;
  try {
    res = await fetch(path, { ...init, headers, body });
  } catch {
    throw new ApiError(0, "network_error", "เชื่อมต่อ API ไม่ได้");
  }

  const requestId = res.headers.get("x-request-id");
  const text = await res.text();
  const data = text ? safeJson(text) : null;

  if (!res.ok) {
    const d = (data ?? {}) as { error?: string; message?: string; details?: unknown };
    throw new ApiError(res.status, d.error ?? "http_error", d.message ?? "เกิดข้อผิดพลาด", d.details, requestId);
  }
  return data as T;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
