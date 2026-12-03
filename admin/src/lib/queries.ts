import { useSyncExternalStore } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, getApiKey } from "./api";
import type {
  CategoryDto,
  ConsumerDto,
  CreatedApiKeyDto,
  DeliveryDto,
  DeliveryStatus,
  HealthDto,
  StoryDetailDto,
  StoryDto,
  StoryStatus,
} from "./types";

/**
 * Data hooks สำหรับ endpoint ที่มีอยู่จริงใน api/ (สเปก §1 ข้อ 2)
 * endpoint ที่ยังไม่มี (nav-counts, dashboard, raw-items ฯลฯ) ยังไม่ถูกเรียก — ให้หน้าแสดง empty state
 */

/** subscribe การเปลี่ยน API key ใน sessionStorage (ใช้ event ที่ setApiKey ยิง) */
function subscribeApiKey(cb: () => void) {
  window.addEventListener("admin:apikey", cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener("admin:apikey", cb);
    window.removeEventListener("storage", cb);
  };
}

export function useHasApiKey(): boolean {
  return useSyncExternalStore(
    subscribeApiKey,
    () => !!getApiKey(),
    () => false,
  );
}

// ---------- หมวด ----------

export function useCategories() {
  const hasKey = useHasApiKey();
  return useQuery({
    queryKey: ["categories"],
    queryFn: () => apiFetch<CategoryDto[]>("/v1/admin/categories"),
    enabled: hasKey,
  });
}

export function useCreateCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { code: string; name: string }) =>
      apiFetch<CategoryDto>("/v1/admin/categories", { method: "POST", json: body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["categories"] }),
  });
}

// ---------- consumer / API key ----------

export function useCreateConsumer() {
  return useMutation({
    mutationFn: (body: { name: string }) =>
      apiFetch<ConsumerDto>("/v1/admin/consumers", { method: "POST", json: body }),
  });
}

export function useSetConsumerCategories() {
  return useMutation({
    mutationFn: ({ consumerId, categoryCodes }: { consumerId: number; categoryCodes: string[] }) =>
      apiFetch<{ consumer_id: number; category_codes: string[] }>(
        `/v1/admin/consumers/${consumerId}/categories`,
        { method: "PUT", json: { category_codes: categoryCodes } },
      ),
  });
}

export function useCreateApiKey() {
  return useMutation({
    mutationFn: (body:
      | { name: string; role: "ingest"; agent_code: string }
      | { name: string; role: "consumer"; consumer_id: number }) =>
      apiFetch<CreatedApiKeyDto>("/v1/admin/api-keys", { method: "POST", json: body }),
  });
}

export function useRevokeApiKey() {
  return useMutation({
    mutationFn: (id: number) =>
      apiFetch<{ id: number; revoked_at: string }>(`/v1/admin/api-keys/${id}/revoke`, { method: "POST" }),
  });
}

export function useCreateAgent() {
  return useMutation({
    mutationFn: (body: { code: string; name: string }) =>
      apiFetch<{ id: number; code: string; name: string }>("/v1/admin/agents", { method: "POST", json: body }),
  });
}

// ---------- ข่าว ----------

export function useStories(status?: StoryStatus, limit = 50) {
  const hasKey = useHasApiKey();
  const qs = new URLSearchParams({ limit: String(limit) });
  if (status) qs.set("status", status);
  return useQuery({
    queryKey: ["stories", status ?? "all", limit],
    queryFn: () => apiFetch<StoryDto[]>(`/v1/admin/stories?${qs.toString()}`),
    enabled: hasKey,
    placeholderData: keepPreviousData,
  });
}

export function useStory(id: number | null) {
  const hasKey = useHasApiKey();
  return useQuery({
    queryKey: ["story", id],
    queryFn: () => apiFetch<StoryDetailDto>(`/v1/admin/stories/${id}`),
    enabled: hasKey && id !== null,
  });
}

export interface StoryPatch {
  title?: string;
  body?: string;
  summary?: string | null;
  tags?: string[];
  category_code?: string;
}

export function useUpdateStory(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: StoryPatch) =>
      apiFetch<StoryDetailDto>(`/v1/admin/stories/${id}`, { method: "PATCH", json: patch }),
    onSuccess: (data) => {
      qc.setQueryData(["story", id], (old: StoryDetailDto | undefined) => (old ? { ...old, ...data } : data));
      void qc.invalidateQueries({ queryKey: ["stories"] });
    },
  });
}

/** approve / reject / publish: ทั้งหมดเปลี่ยนสถานะ จึง invalidate คิวและรายการข่าว */
export type StoryTransitionResult = StoryDetailDto & { webhook_deliveries_enqueued?: number };

export function useStoryTransition(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (action: { kind: "approve" } | { kind: "reject"; reason: string } | { kind: "publish" }) => {
      if (action.kind === "reject") {
        return apiFetch<StoryTransitionResult>(`/v1/admin/stories/${id}/reject`, {
          method: "POST",
          json: { reason: action.reason },
        });
      }
      return apiFetch<StoryTransitionResult>(`/v1/admin/stories/${id}/${action.kind}`, { method: "POST" });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["story", id] });
      void qc.invalidateQueries({ queryKey: ["stories"] });
      void qc.invalidateQueries({ queryKey: ["nav-counts"] });
    },
  });
}

// ---------- webhook ----------

export function useDeliveries(status?: DeliveryStatus, limit = 50) {
  const hasKey = useHasApiKey();
  const qs = new URLSearchParams({ limit: String(limit) });
  if (status) qs.set("status", status);
  return useQuery({
    queryKey: ["deliveries", status ?? "all", limit],
    queryFn: () => apiFetch<DeliveryDto[]>(`/v1/admin/webhook-deliveries?${qs.toString()}`),
    enabled: hasKey,
    placeholderData: keepPreviousData,
  });
}

export function useRetryDelivery() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      apiFetch<{ id: number; status: DeliveryStatus }>(`/v1/admin/webhook-deliveries/${id}/retry`, { method: "POST" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["deliveries"] });
      void qc.invalidateQueries({ queryKey: ["nav-counts"] });
    },
  });
}

// ---------- badge + health ----------

/**
 * badge แทน nav-counts (ยังไม่มี endpoint) — คำนวณจาก list ที่มีอยู่แล้ว
 * - reviewQueue = จำนวน draft (ตัดที่ 100)
 * - webhookFailures = delivery สถานะ failed (ตัดที่ 200)
 * rawPending และ failed (ingest) ยังไม่มีแหล่งข้อมูล → null (ซ่อน badge)
 */
export function useNavCounts() {
  const hasKey = useHasApiKey();
  return useQuery({
    queryKey: ["nav-counts"],
    enabled: hasKey,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const [drafts, failed] = await Promise.all([
        apiFetch<StoryDto[]>("/v1/admin/stories?status=draft&limit=100"),
        apiFetch<DeliveryDto[]>("/v1/admin/webhook-deliveries?status=failed&limit=200"),
      ]);
      return {
        rawPending: null as number | null,
        reviewQueue: drafts.length,
        failed: null as number | null,
        webhookFailures: failed.length,
      };
    },
  });
}

/** GET /health (ไม่ต้องใช้ API key) — 503 คืน status degraded ให้ map เป็น down */
export function useHealth() {
  return useQuery({
    queryKey: ["health"],
    refetchInterval: 60_000,
    queryFn: async (): Promise<HealthDto | null> => {
      let res: Response;
      try {
        res = await fetch("/health", { headers: { Accept: "application/json" } });
      } catch {
        return null; // ไม่ทราบสถานะ
      }
      const body = (await res.json().catch(() => null)) as { status?: string; db?: string } | null;
      if (res.ok && body?.status === "ok") return { status: "ok", db: body.db ?? "ok" };
      return { status: "down", db: body?.db ?? "unknown" };
    },
  });
}
