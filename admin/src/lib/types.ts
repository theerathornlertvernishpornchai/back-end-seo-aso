/** DTO ตามที่ api/src ส่งออกจริง (ตรวจจาก routes/admin.ts, routes/admin-read.ts และ lib/stories.ts) */

export type StoryStatus = "draft" | "approved" | "published" | "rejected";
export type DeliveryStatus = "pending" | "delivered" | "failed";
export type ApiKeyRole = "ingest" | "consumer" | "admin";

export interface StoryDto {
  id: number;
  title: string;
  summary: string | null;
  body: string;
  category: string | null;
  tags: string[];
  language: string;
  status: StoryStatus;
  published_at: string | null;
  updated_at: string;
  sources: { source_name: string; source_url: string }[];
  images: { url: string; mime: string; width: number; height: number }[];
}

/** ต้นฉบับ = raw item แรกที่สร้างข่าวนี้ (ฐานของ diff) */
export interface OriginalDto {
  raw_item_id: number;
  title: string;
  body: string;
  summary: string | null;
  source_name: string;
  source_url: string;
  published_at: string | null;
}

export interface StoryDetailDto extends StoryDto {
  original: OriginalDto | null;
  merged_raw_items: number;
  raw_items: {
    id: number;
    agent_id: number;
    external_id: string;
    source_name: string;
    source_url: string;
    created_at: string;
  }[];
}

/** categories ส่ง Prisma object ตรงๆ (camelCase) */
export interface CategoryDto {
  id: number;
  code: string;
  name: string;
  createdAt: string;
}

export interface CategoryUsageDetails {
  stories: number;
  raw_items: number;
  consumer_links: number;
  webhook_subscriptions: number;
}

export interface AgentDto {
  id: number;
  code: string;
  name: string;
  created_at: string;
}

export interface ConsumerDto {
  id: number;
  name: string;
  created_at: string;
  category_codes: string[];
  active_key_count: number;
}

export interface ApiKeyDto {
  id: number;
  name: string;
  role: ApiKeyRole;
  agent_code: string | null;
  consumer_id: number | null;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

export interface SubscriptionDto {
  id: number;
  consumer_id: number;
  consumer_name: string;
  category: string;
  url: string;
  active: boolean;
  created_at: string;
  failed_deliveries: number;
}

export interface CreatedSubscriptionDto {
  id: number;
  consumer_id: number;
  category: string;
  url: string;
  secret: string;
}

export interface DeliveryDto {
  id: number;
  subscription_id: number;
  story_id: number;
  status: DeliveryStatus;
  attempts: number;
  next_attempt_at: string;
  response_status: number | null;
  last_error: string | null;
  delivered_at: string | null;
}

export interface CreatedApiKeyDto {
  id: number;
  name: string;
  role: "ingest" | "consumer";
  api_key: string;
  note: string;
}

export interface RawItemDto {
  id: number;
  agent_code: string;
  external_id: string;
  source_name: string;
  source_url: string;
  title: string;
  language: string;
  category: string | null;
  published_at: string | null;
  created_at: string;
  story_id: number | null;
  story_status: StoryStatus | null;
}

export interface RawItemDetailDto {
  id: number;
  agent_code: string;
  external_id: string;
  source_name: string;
  source_url: string;
  title: string;
  body: string;
  summary: string | null;
  tags: string[];
  language: string;
  category: string | null;
  image_urls: string[];
  published_at: string | null;
  created_at: string;
  story_id: number | null;
}

export interface ImageDto {
  id: number;
  story_id: number;
  story_title: string;
  story_status: StoryStatus;
  url: string;
  mime: string;
  width: number;
  height: number;
  bytes: number;
  source_url: string;
  created_at: string;
}

export interface AuditDto {
  id: number;
  actor_key_id: number | null;
  actor_name: string | null;
  action: string;
  entity_type: string;
  entity_id: number;
  detail: Record<string, unknown> | null;
  created_at: string;
}

export interface Page<T> {
  items: T[];
  next_cursor: number | null;
}

export interface NavCountsDto {
  rawPending: number;
  reviewQueue: number;
  failed: number;
  webhookFailures: number;
}

export interface DashboardDto {
  range: "today" | "7d";
  since: string;
  kpi: {
    draft_stories: number;
    raw_items: number;
    duplicates_merged: number;
    ingest_failed_24h: number | null;
    webhook_failed: number;
    api_keys_attention: number;
  };
  recent_stories: { id: number; title: string; status: StoryStatus; at: string }[];
}

export interface AdminHealthDto {
  status: "ok" | "degraded" | "down";
  db: string;
  checks: {
    webhook_success_rate_24h: number | null;
    webhook_sample_24h: number;
    retry_backlog: number;
    image_storage_bytes: number;
    agents: { code: string; name: string; last_ingest_at: string | null; stale: boolean }[];
  };
  thresholds: {
    webhook_success_min: number;
    webhook_min_sample: number;
    retry_backlog_max: number;
    agent_silence_hours: number;
  };
}

export interface HealthDto {
  status: "ok" | "degraded" | "down";
  db: string;
}
