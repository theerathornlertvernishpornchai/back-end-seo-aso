import { ApiError, getApiKey } from "./api";

export type DeployKind = "static" | "spa" | "nextjs";
export type DeployStatus = "running" | "succeeded" | "failed";

export interface DeployConfigDto {
  secret_key_configured: boolean;
  cloudflare_configured: boolean;
  max_upload_bytes: number;
  max_unpacked_bytes: number;
}

export interface ZoneDto {
  id: string;
  name: string;
  status: string;
}

export interface DeployTargetDto {
  id: number;
  name: string;
  host: string;
  ssh_port: number;
  ssh_user: string;
  auth_method: "password" | "key";
  public_ip: string | null;
  host_fingerprint: string | null;
  verified: boolean;
  port_range: { start: number; end: number };
  disabled: boolean;
  sites_count: number;
  created_at: string;
}

export interface DeploymentDto {
  id: number;
  site_id: number;
  release: string;
  status: DeployStatus;
  /** "deploy" หรือ "rollback" */
  kind: string;
  size_bytes: number;
  file_count: number;
  created_at: string;
  finished_at: string | null;
  actor_admin_id: number | null;
  log?: string;
}

export interface DeploySiteDto {
  id: number;
  target_id: number;
  target_name: string;
  name: string;
  kind: DeployKind;
  domain: string | null;
  url: string | null;
  port: number | null;
  zone_id: string | null;
  /** ระบบนี้สร้าง DNS record ให้ไซต์นี้ไว้ */
  dns_managed: boolean;
  current_release: string | null;
  last_deployment: DeploymentDto | null;
  created_at: string;
}

/** สถานะรวมของไซต์ (ป้ายเดียว) */
export type SiteState = "online" | "http_error" | "unreachable" | "dns_error" | "blocked" | "no_domain" | "never_deployed";

export interface HttpProbeDto {
  state: Exclude<SiteState, "no_domain" | "never_deployed">;
  url: string;
  scheme: "https" | "http" | null;
  status_code: number | null;
  latency_ms: number | null;
  error: string | null;
  https_error: string | null;
  checked_at: string;
}

export interface ServerStatusDto {
  checked: boolean;
  reason?: string;
  deployed?: boolean;
  release?: string | null;
  in_sync?: boolean;
  vhost?: boolean;
  service?: string;
  error?: string;
}

export interface SiteStatusDto {
  site_id: number;
  state: SiteState;
  http: HttpProbeDto | null;
  server: ServerStatusDto | null;
  checked_at: string;
}

export interface DomainCheckDto {
  domain: string;
  valid: boolean;
  used_by: {
    id: number;
    name: string;
    kind: DeployKind;
    target_id: number;
    target_name: string;
    current_release: string | null;
    dns_managed: boolean;
  } | null;
  dns: {
    checked: true;
    records: { type: string; content: string; proxied: boolean }[];
    points_to_target: boolean | null;
    owned_by_used_site: boolean;
    /** มี record อยู่แต่ชี้ที่อื่นและไม่ใช่ของระบบนี้ → จะไม่เขียนทับ */
    conflict: boolean;
  } | null;
  /** nginx บนเซิร์ฟเวอร์ปลายทางประกาศโดเมนนี้อยู่แล้ว (ตรวจเมื่อส่ง target_id) */
  on_server: { checked: true; conflicts: { domain: string; file: string }[] } | { checked: false; error: string } | null;
}

export interface ServerScanEntry {
  domain: string;
  file: string;
  kind: "managed" | "external";
  site: { id: number; name: string } | null;
}

export interface ServerScanDto {
  scanned_at: string;
  count: number;
  entries: ServerScanEntry[];
}

export interface DeleteSiteResultDto {
  deleted: true;
  server_removed: boolean;
  dns_removed: boolean | null;
  warnings: string[];
}

export interface ProbeDto {
  fingerprint: string;
  helper_ok: boolean;
  helper_output: string;
  pinned: boolean;
}

export interface CreateTargetInput {
  name: string;
  host: string;
  ssh_port: number;
  ssh_user: string;
  public_ip?: string;
  ssh_password: string;
  port_range_start: number;
  port_range_end: number;
}

export interface CreateSiteInput {
  target_id: number;
  name: string;
  kind: DeployKind;
  domain?: string;
  zone_id?: string;
  /** โดเมนมีไซต์อื่นใช้อยู่: ลบไซต์เดิมทิ้งแล้วสร้างใหม่แทน */
  replace_existing?: boolean;
}

/** release id (YYYYMMDDHHmmss, UTC) → เวลาอ่านง่าย */
export function releaseToDate(release: string): Date | null {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(release);
  if (!m) return null;
  return new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!));
}

/**
 * ส่งไฟล์ zip เป็น body ตรงๆ (ไม่ใช้ multipart) พร้อมรายงานความคืบหน้า
 * ใช้ XMLHttpRequest เพราะ fetch ไม่มี upload progress; cookie ของ session ถูกส่งอัตโนมัติ (same-origin)
 */
export function uploadDeployZip(
  siteId: number,
  file: File,
  onProgress: (percent: number) => void,
): Promise<{ deployment_id: number; release: string; status: DeployStatus }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/v1/admin/deploy/sites/${siteId}/deployments`);
    xhr.setRequestHeader("Content-Type", "application/zip");
    xhr.setRequestHeader("Accept", "application/json");
    const key = getApiKey();
    if (key) xhr.setRequestHeader("X-API-Key", key);

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress(Math.min(100, Math.round((e.loaded / e.total) * 100)));
    };
    xhr.onerror = () => reject(new ApiError(0, "network_error", "เชื่อมต่อ API ไม่ได้"));
    xhr.onload = () => {
      let data: { error?: string; message?: string; details?: unknown; deployment_id?: number; release?: string; status?: DeployStatus } = {};
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : {};
      } catch {
        /* ใช้ค่าเริ่มต้นด้านล่าง */
      }
      if (xhr.status >= 200 && xhr.status < 300 && data.deployment_id) {
        resolve({ deployment_id: data.deployment_id, release: data.release ?? "", status: data.status ?? "running" });
        return;
      }
      reject(new ApiError(xhr.status, data.error ?? "http_error", data.message ?? "เกิดข้อผิดพลาด", data.details, xhr.getResponseHeader("x-request-id")));
    };
    xhr.send(file);
  });
}
