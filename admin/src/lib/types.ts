/** DTO ตามที่ api/src ส่งออกจริง (ตรวจจาก routes/admin.ts และ lib/stories.ts) */

export type StoryStatus = "draft" | "approved" | "published" | "rejected";
export type DeliveryStatus = "pending" | "delivered" | "failed";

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

export interface StoryDetailDto extends StoryDto {
  raw_items: {
    id: number;
    agent_id: number;
    external_id: string;
    source_name: string;
    source_url: string;
    created_at: string;
  }[];
}

/** categories และ consumers ส่ง Prisma object ตรงๆ (camelCase) */
export interface CategoryDto {
  id: number;
  code: string;
  name: string;
  createdAt: string;
}

export interface ConsumerDto {
  id: number;
  name: string;
  createdAt: string;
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

export interface HealthDto {
  status: "ok" | "degraded" | "down";
  db: string;
}
