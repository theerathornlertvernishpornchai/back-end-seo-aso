import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, apiFetch, getApiKey } from "./api";
import { useHasAccess } from "./queries";

export type GameStatus = "draft" | "published";

export interface GameVersionDto {
  id: number;
  version: number;
  sha256: string;
  bytes: number;
  file_count: number;
  unpacked_bytes: number;
  /** โฟลเดอร์ห่อชั้นนอกใน zip (เช่น "dist/") ว่าง = index.html อยู่ที่ root */
  root_prefix: string;
  entry: string;
  notes: string | null;
  created_at: string;
}

export interface GameDto {
  id: number;
  slug: string;
  title: string;
  description: string | null;
  category: { code: string; name: string };
  tags: string[];
  status: GameStatus;
  active_version_id: number | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  versions: GameVersionDto[];
}

export interface CreateGameInput {
  slug: string;
  title: string;
  description?: string;
  category_code: string;
  tags: string[];
}

export const GAME_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const GAME_MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

export function useGames() {
  const hasAccess = useHasAccess();
  return useQuery({
    queryKey: ["games"],
    queryFn: () => apiFetch<{ items: GameDto[] }>("/v1/admin/games").then((r) => r.items),
    enabled: hasAccess,
  });
}

export function useCreateGame() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateGameInput) => apiFetch<GameDto>("/v1/admin/games", { method: "POST", json: body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["games"] }),
  });
}

export function usePublishGame() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, version }: { id: number; version?: number }) =>
      apiFetch<GameDto>(`/v1/admin/games/${id}/publish`, { method: "POST", json: version ? { version } : {} }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["games"] }),
  });
}

export function useUnpublishGame() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => apiFetch<GameDto>(`/v1/admin/games/${id}/unpublish`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["games"] }),
  });
}

export function useDeleteGame() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => apiFetch<null>(`/v1/admin/games/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["games"] }),
  });
}

/**
 * ส่ง zip เป็น body ตรงๆ พร้อมรายงานความคืบหน้า (XMLHttpRequest เพราะ fetch ไม่มี upload progress)
 * cookie ของ session ถูกส่งอัตโนมัติ (same-origin)
 */
export function uploadGameVersion(
  gameId: number,
  file: File,
  notes: string,
  onProgress: (percent: number) => void,
): Promise<GameVersionDto> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const query = notes.trim() ? `?notes=${encodeURIComponent(notes.trim())}` : "";
    xhr.open("POST", `/v1/admin/games/${gameId}/versions${query}`);
    xhr.setRequestHeader("Content-Type", "application/zip");
    xhr.setRequestHeader("Accept", "application/json");
    const key = getApiKey();
    if (key) xhr.setRequestHeader("X-API-Key", key);

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress(Math.min(100, Math.round((e.loaded / e.total) * 100)));
    };
    xhr.onerror = () => reject(new ApiError(0, "network_error", "เชื่อมต่อ API ไม่ได้"));
    xhr.onload = () => {
      let data: { error?: string; message?: string; details?: unknown } & Partial<GameVersionDto> = {};
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : {};
      } catch {
        /* ใช้ค่าเริ่มต้นด้านล่าง */
      }
      if (xhr.status >= 200 && xhr.status < 300 && data.id) {
        resolve(data as GameVersionDto);
        return;
      }
      reject(new ApiError(xhr.status, data.error ?? "http_error", data.message ?? "เกิดข้อผิดพลาด", data.details, xhr.getResponseHeader("x-request-id")));
    };
    xhr.send(file);
  });
}

/** ดาวน์โหลด zip ของเวอร์ชัน (ต้องแนบ X-API-Key ถ้าใช้ key จึงดึงเป็น blob) */
export async function downloadGameVersion(gameId: number, version: number, filename: string): Promise<void> {
  const headers = new Headers();
  const key = getApiKey();
  if (key) headers.set("X-API-Key", key);
  const res = await fetch(`/v1/admin/games/${gameId}/versions/${version}/bundle`, { headers });
  if (!res.ok) throw new ApiError(res.status, "download_error", "ดาวน์โหลดไม่สำเร็จ");
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
