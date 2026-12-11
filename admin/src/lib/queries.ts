import { useSyncExternalStore } from "react";
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { apiFetch, getApiKey } from "./api";
import { changeOwnPassword, fetchMe, type AdminUserDto } from "./auth";
import type {
  CreateSiteInput,
  CreateTargetInput,
  DeleteSiteResultDto,
  DeployConfigDto,
  DeploymentDto,
  DomainCheckDto,
  ServerScanDto,
  SiteStatusDto,
  DeploySiteDto,
  DeployStatus,
  DeployTargetDto,
  ProbeDto,
  ZoneDto,
} from "./deploy";
import type {
  AdminHealthDto,
  AgentDto,
  ApiKeyDto,
  AuditDto,
  CategoryDto,
  ConsumerDto,
  CreatedApiKeyDto,
  CreatedSubscriptionDto,
  DashboardDto,
  DeliveryDto,
  DeliveryStatus,
  HealthDto,
  ImageDto,
  NavCountsDto,
  Page,
  RawItemDetailDto,
  RawItemDto,
  StoryDetailDto,
  StoryDto,
  StoryStatus,
  SubscriptionDto,
} from "./types";

/**
 * Data hooks ของหลังบ้าน — ทุกตัวเรียก endpoint ที่มีอยู่จริงใน api/
 * การ mutate จะ invalidate เฉพาะ cache ที่เกี่ยวข้อง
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

/** ผู้ใช้ปัจจุบัน (session หรือ API key) — null = ยังไม่ได้ login */
export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: fetchMe,
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/** มีสิทธิ์เข้าหน้าแอดมินหรือไม่: มี API key ในแท็บ หรือ login แล้ว */
export function useHasAccess(): boolean {
  const hasKey = useHasApiKey();
  const me = useMe();
  return hasKey || !!me.data;
}

// ---------- หมวด ----------

export function useCategories() {
  const hasKey = useHasAccess();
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

export function useRenameCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name }: { id: number; name: string }) =>
      apiFetch<CategoryDto>(`/v1/admin/categories/${id}`, { method: "PATCH", json: { name } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["categories"] }),
  });
}

export function useDeleteCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => apiFetch<void>(`/v1/admin/categories/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["categories"] }),
  });
}

// ---------- บอท (agents) ----------

export function useAgents() {
  const hasKey = useHasAccess();
  return useQuery({
    queryKey: ["agents"],
    queryFn: () => apiFetch<AgentDto[]>("/v1/admin/agents"),
    enabled: hasKey,
  });
}

export function useCreateAgent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { code: string; name: string }) =>
      apiFetch<AgentDto>("/v1/admin/agents", { method: "POST", json: body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["agents"] });
      void qc.invalidateQueries({ queryKey: ["admin-health"] });
    },
  });
}

// ---------- consumer ----------

export function useConsumers() {
  const hasKey = useHasAccess();
  return useQuery({
    queryKey: ["consumers"],
    queryFn: () => apiFetch<ConsumerDto[]>("/v1/admin/consumers"),
    enabled: hasKey,
  });
}

export function useCreateConsumer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string }) =>
      apiFetch<ConsumerDto>("/v1/admin/consumers", { method: "POST", json: body }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["consumers"] }),
  });
}

export function useSetConsumerCategories() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ consumerId, categoryCodes }: { consumerId: number; categoryCodes: string[] }) =>
      apiFetch<{ consumer_id: number; category_codes: string[] }>(
        `/v1/admin/consumers/${consumerId}/categories`,
        { method: "PUT", json: { category_codes: categoryCodes } },
      ),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["consumers"] }),
  });
}

// ---------- API key ----------

export function useApiKeys(status: "active" | "revoked" | "all") {
  const hasKey = useHasAccess();
  return useQuery({
    queryKey: ["api-keys", status],
    queryFn: () => apiFetch<ApiKeyDto[]>(`/v1/admin/api-keys?status=${status}&limit=200`),
    enabled: hasKey,
    placeholderData: keepPreviousData,
  });
}

export function useCreateApiKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body:
      | { name: string; role: "ingest"; agent_code: string }
      | { name: string; role: "consumer"; consumer_id: number }) =>
      apiFetch<CreatedApiKeyDto>("/v1/admin/api-keys", { method: "POST", json: body }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["api-keys"] }),
  });
}

export function useRevokeApiKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      apiFetch<{ id: number; revoked_at: string }>(`/v1/admin/api-keys/${id}/revoke`, { method: "POST" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["api-keys"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}

// ---------- webhook subscriptions ----------

export function useSubscriptions() {
  const hasKey = useHasAccess();
  return useQuery({
    queryKey: ["subscriptions"],
    queryFn: () => apiFetch<SubscriptionDto[]>("/v1/admin/webhook-subscriptions?limit=200"),
    enabled: hasKey,
  });
}

export function useCreateSubscription() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { consumer_id: number; category_code: string; url: string }) =>
      apiFetch<CreatedSubscriptionDto>("/v1/admin/webhook-subscriptions", { method: "POST", json: body }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["subscriptions"] }),
  });
}

// ---------- ข่าว ----------

export function useStories(status?: StoryStatus, limit = 50) {
  const hasKey = useHasAccess();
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
  const hasKey = useHasAccess();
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

/** approve / reject / publish / unpublish: ทั้งหมดเปลี่ยนสถานะ จึง invalidate คิวและรายการข่าว */
export type StoryTransitionResult = StoryDetailDto & { webhook_deliveries_enqueued?: number };

export function useStoryTransition(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      action: { kind: "approve" } | { kind: "reject"; reason: string } | { kind: "publish" } | { kind: "unpublish" },
    ) => {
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
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}

/** คืนข่าวที่เผยแพร่แล้วกลับเป็นอนุมัติ — ใช้จากหน้ารายการ Stories */
export function useUnpublishStory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => apiFetch<StoryDetailDto>(`/v1/admin/stories/${id}/unpublish`, { method: "POST" }),
    onSuccess: (_data, id) => {
      void qc.invalidateQueries({ queryKey: ["story", id] });
      void qc.invalidateQueries({ queryKey: ["stories"] });
      void qc.invalidateQueries({ queryKey: ["nav-counts"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}

// ---------- raw items / ingestion / รูป / audit (cursor pagination) ----------

export interface RawItemFilters {
  agent_code?: string;
  story_status?: StoryStatus;
  category?: string;
  q?: string;
}

function withParams(path: string, params: Record<string, string | number | undefined | null>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
  }
  const s = qs.toString();
  return s ? `${path}?${s}` : path;
}

export function useRawItems(filters: RawItemFilters) {
  const hasKey = useHasAccess();
  return useInfiniteQuery({
    queryKey: ["raw-items", filters],
    enabled: hasKey,
    initialPageParam: null as number | null,
    queryFn: ({ pageParam }) =>
      apiFetch<Page<RawItemDto>>(withParams("/v1/admin/raw-items", { ...filters, limit: 50, cursor: pageParam })),
    getNextPageParam: (last) => last.next_cursor,
  });
}

export function useRawItem(id: number | null) {
  const hasKey = useHasAccess();
  return useQuery({
    queryKey: ["raw-item", id],
    enabled: hasKey && id !== null,
    queryFn: () => apiFetch<RawItemDetailDto>(`/v1/admin/raw-items/${id}`),
  });
}

export function useImages() {
  const hasKey = useHasAccess();
  return useInfiniteQuery({
    queryKey: ["images"],
    enabled: hasKey,
    initialPageParam: null as number | null,
    queryFn: ({ pageParam }) =>
      apiFetch<Page<ImageDto>>(withParams("/v1/admin/images", { limit: 48, cursor: pageParam })),
    getNextPageParam: (last) => last.next_cursor,
  });
}

export interface AuditFilters {
  entity_type?: string;
  action?: string;
  action_prefix?: string;
}

export function useAuditLogs(filters: AuditFilters) {
  const hasKey = useHasAccess();
  return useInfiniteQuery({
    queryKey: ["audit-logs", filters],
    enabled: hasKey,
    initialPageParam: null as number | null,
    queryFn: ({ pageParam }) =>
      apiFetch<Page<AuditDto>>(withParams("/v1/admin/audit-logs", { ...filters, limit: 50, cursor: pageParam })),
    getNextPageParam: (last) => last.next_cursor,
  });
}

// ---------- ส่งข่าว (deliveries) ----------

export function useDeliveries(status?: DeliveryStatus, limit = 50) {
  const hasKey = useHasAccess();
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
      void qc.invalidateQueries({ queryKey: ["admin-health"] });
    },
  });
}

// ---------- ตัวเลขสรุป / dashboard / health ----------

/** badge ของ sidebar และ topbar — จาก GET /v1/admin/nav-counts */
export function useNavCounts() {
  const hasKey = useHasAccess();
  return useQuery({
    queryKey: ["nav-counts"],
    enabled: hasKey,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    queryFn: () => apiFetch<NavCountsDto>("/v1/admin/nav-counts"),
  });
}

export function useDashboard(range: "today" | "7d") {
  const hasKey = useHasAccess();
  return useQuery({
    queryKey: ["dashboard", range],
    enabled: hasKey,
    refetchInterval: 60_000,
    queryFn: () => apiFetch<DashboardDto>(`/v1/admin/dashboard?range=${range}`),
    placeholderData: keepPreviousData,
  });
}

/** สุขภาพระบบฉบับเต็ม (ต้องมี API key) — 503 หมายถึง DB ใช้ไม่ได้ */
export function useAdminHealth() {
  const hasKey = useHasAccess();
  return useQuery({
    queryKey: ["admin-health"],
    enabled: hasKey,
    refetchInterval: 60_000,
    queryFn: () => apiFetch<AdminHealthDto>("/v1/admin/health"),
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
// ---------- ผู้ใช้แอดมิน (สเปก §4.3: owner แก้ได้, admin ดูอย่างเดียว) ----------

export function useUsers() {
  const hasAccess = useHasAccess();
  return useQuery({
    queryKey: ["users"],
    queryFn: () => apiFetch<AdminUserDto[]>("/v1/admin/users"),
    enabled: hasAccess,
  });
}

export function useCreateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; email: string; role: AdminUserDto["role"]; password: string }) =>
      apiFetch<AdminUserDto>("/v1/admin/users", { method: "POST", json: body }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["users"] }),
  });
}

export function useUpdateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...patch }: { id: number; name?: string; role?: AdminUserDto["role"]; disabled?: boolean }) =>
      apiFetch<AdminUserDto>(`/v1/admin/users/${id}`, { method: "PATCH", json: patch }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["users"] }),
  });
}

export function useResetUserPassword() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, password }: { id: number; password: string }) =>
      apiFetch<void>(`/v1/admin/users/${id}/reset-password`, { method: "POST", json: { password } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["users"] }),
  });
}

export function useChangeOwnPassword() {
  return useMutation({
    mutationFn: ({ current, next }: { current: string; next: string }) => changeOwnPassword(current, next),
  });
}

// ---------- Server Deploy ----------

export function useDeployConfig() {
  const hasAccess = useHasAccess();
  return useQuery({
    queryKey: ["deploy-config"],
    queryFn: () => apiFetch<DeployConfigDto>("/v1/admin/deploy/config"),
    enabled: hasAccess,
    staleTime: 60_000,
  });
}

export function useDeployTargets() {
  const hasAccess = useHasAccess();
  return useQuery({
    queryKey: ["deploy-targets"],
    queryFn: () => apiFetch<DeployTargetDto[]>("/v1/admin/deploy/targets"),
    enabled: hasAccess,
  });
}

export function useCreateDeployTarget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateTargetInput) => apiFetch<DeployTargetDto>("/v1/admin/deploy/targets", { method: "POST", json: body }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["deploy-targets"] }),
  });
}

export function usePatchDeployTarget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...patch }: { id: number; disabled?: boolean; reset_fingerprint?: true }) =>
      apiFetch<DeployTargetDto>(`/v1/admin/deploy/targets/${id}`, { method: "PATCH", json: patch }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["deploy-targets"] }),
  });
}

/** ทดสอบเชื่อมต่อ (และยืนยัน host key เมื่อส่ง confirm_fingerprint มาด้วย) */
export function useTestDeployTarget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, confirm_fingerprint }: { id: number; confirm_fingerprint?: string }) =>
      apiFetch<ProbeDto>(`/v1/admin/deploy/targets/${id}/test`, { method: "POST", json: confirm_fingerprint ? { confirm_fingerprint } : {} }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["deploy-targets"] }),
  });
}

/** สแกนโดเมนบน nginx ของเซิร์ฟเวอร์ (อ่านอย่างเดียว ขอข้อมูลสดทุกครั้งที่กด) */
export function useScanDeployTarget() {
  return useMutation({
    mutationFn: (id: number) => apiFetch<ServerScanDto>(`/v1/admin/deploy/targets/${id}/scan`),
  });
}

export function useDeployZones(enabled: boolean) {
  const hasAccess = useHasAccess();
  return useQuery({
    queryKey: ["deploy-zones"],
    queryFn: () => apiFetch<{ configured: boolean; zones: ZoneDto[] }>("/v1/admin/deploy/cloudflare/zones"),
    enabled: hasAccess && enabled,
    staleTime: 60_000,
  });
}

export function useDeploySites(targetId: number | undefined) {
  const hasAccess = useHasAccess();
  return useQuery({
    queryKey: ["deploy-sites", targetId],
    queryFn: () => apiFetch<DeploySiteDto[]>(`/v1/admin/deploy/sites?target_id=${targetId}`),
    enabled: hasAccess && targetId !== undefined,
  });
}

export function useCreateDeploySite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateSiteInput) => apiFetch<DeploySiteDto>("/v1/admin/deploy/sites", { method: "POST", json: body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["deploy-sites"] });
      void qc.invalidateQueries({ queryKey: ["deploy-targets"] });
    },
  });
}

export function useDeployments(siteId: number | undefined) {
  const hasAccess = useHasAccess();
  return useQuery({
    queryKey: ["deployments", siteId],
    queryFn: () => apiFetch<DeploymentDto[]>(`/v1/admin/deploy/sites/${siteId}/deployments`),
    enabled: hasAccess && siteId !== undefined,
  });
}

/** รายละเอียด + log ของการ deploy: ถามซ้ำทุก 1.5 วินาทีระหว่างที่ยังรันอยู่ */
export function useDeployment(id: number | undefined) {
  const hasAccess = useHasAccess();
  return useQuery({
    queryKey: ["deployment", id],
    queryFn: () => apiFetch<DeploymentDto>(`/v1/admin/deploy/deployments/${id}`),
    enabled: hasAccess && id !== undefined,
    refetchInterval: (query) => (query.state.data?.status === "running" ? 1500 : false),
  });
}

/**
 * สถานะออนไลน์ของไซต์ — ถามซ้ำทุก 30 วินาทีขณะเปิดหน้าอยู่ (หยุดเองเมื่อแท็บอยู่เบื้องหลัง)
 * deep = ถามเซิร์ฟเวอร์ปลายทางผ่าน SSH ด้วย (ใช้เฉพาะไซต์ที่เลือก ไม่ใช้กับทุกแถว)
 */
export function useSiteStatus(siteId: number | undefined, deep = false) {
  const hasAccess = useHasAccess();
  return useQuery({
    queryKey: ["deploy-site-status", siteId, deep],
    queryFn: () => apiFetch<SiteStatusDto>(`/v1/admin/deploy/sites/${siteId}/status?deep=${deep ? 1 : 0}`),
    enabled: hasAccess && siteId !== undefined,
    refetchInterval: 30_000,
    staleTime: 10_000,
  });
}

/** ตรวจโดเมนก่อนสร้างไซต์: มีไซต์ไหนใช้อยู่ / DNS ใน Cloudflare เป็นอย่างไร */
export function useDomainCheck(p: { domain: string; zoneId?: string; targetId?: number; enabled: boolean }) {
  const hasAccess = useHasAccess();
  const qs = new URLSearchParams({ domain: p.domain });
  if (p.zoneId) qs.set("zone_id", p.zoneId);
  if (p.targetId) qs.set("target_id", String(p.targetId));
  return useQuery({
    queryKey: ["deploy-domain-check", p.domain, p.zoneId ?? null, p.targetId ?? null],
    queryFn: () => apiFetch<DomainCheckDto>(`/v1/admin/deploy/domains/check?${qs.toString()}`),
    enabled: hasAccess && p.enabled && p.domain !== "",
    staleTime: 0,
    gcTime: 0,
  });
}

export function useDeleteSite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, confirm, deleteDns, force }: { id: number; confirm: string; deleteDns: boolean; force: boolean }) => {
      const qs = new URLSearchParams({ confirm, delete_dns: String(deleteDns), force: String(force) });
      return apiFetch<DeleteSiteResultDto>(`/v1/admin/deploy/sites/${id}?${qs.toString()}`, { method: "DELETE" });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["deploy-sites"] });
      void qc.invalidateQueries({ queryKey: ["deploy-targets"] });
      void qc.invalidateQueries({ queryKey: ["deploy-site-status"] });
      void qc.invalidateQueries({ queryKey: ["deployments"] });
    },
  });
}

export function useRollbackSite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ siteId, release }: { siteId: number; release: string }) =>
      apiFetch<{ deployment_id: number; release: string; status: DeployStatus }>(`/v1/admin/deploy/sites/${siteId}/rollback`, {
        method: "POST",
        json: { release },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["deploy-sites"] });
      void qc.invalidateQueries({ queryKey: ["deployments"] });
    },
  });
}
