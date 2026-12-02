import { createHmac, randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { prisma } from "../db.js";

export const MAX_DELIVERY_ATTEMPTS = 5;
// backoff หลังความพยายามที่ 1..4 (ความพยายามที่ 5 คือครั้งสุดท้าย)
const BACKOFF_MS = [30_000, 2 * 60_000, 10 * 60_000, 30 * 60_000];
const SEND_TIMEOUT_MS = 10_000;
const CLAIM_LEASE_MS = 5 * 60_000;

export function generateWebhookSecret(): string {
  return randomBytes(32).toString("base64url");
}

/** โดเมนต้องตรงกับ allowlist หรือเป็น subdomain ของโดเมนนั้น */
export function isUrlAllowed(rawUrl: string, allowedDomains: string[]): boolean {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && url.hostname === "localhost")) {
    return false;
  }
  const host = url.hostname.toLowerCase();
  return allowedDomains.some((d) => host === d || host.endsWith(`.${d}`));
}

/** ลายเซ็นของ webhook: `t=<unix>,v1=<hex(HMAC_SHA256(secret, "<t>.<body>"))>` */
export function signPayload(secret: string, timestamp: number, body: string): string {
  const v1 = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
  return `t=${timestamp},v1=${v1}`;
}

/** สร้าง delivery ให้ทุกการสมัครที่ active และตรงหมวด (idempotent ผ่าน unique key) */
export async function enqueueStoryPublished(
  db: Pick<PrismaClient, "webhookSubscription" | "webhookDelivery">,
  story: { id: number; categoryId: number | null },
  payload: unknown,
  allowedDomains: string[],
): Promise<number> {
  if (story.categoryId === null) return 0;
  const subs = await db.webhookSubscription.findMany({
    where: { active: true, categoryId: story.categoryId },
  });
  const targets = subs.filter((s) => isUrlAllowed(s.url, allowedDomains));
  if (targets.length === 0) return 0;

  const result = await db.webhookDelivery.createMany({
    data: targets.map((s) => ({
      subscriptionId: s.id,
      storyId: story.id,
      payload: payload as object,
      nextAttemptAt: new Date(),
    })),
    skipDuplicates: true,
  });
  return result.count;
}

export interface DispatchResult {
  claimed: number;
  delivered: number;
  failed: number;
  retrying: number;
}

/** ส่ง delivery ที่ถึงเวลาแล้ว หนึ่งรอบ */
export async function dispatchDueDeliveries(allowedDomains: string[], batchSize = 20): Promise<DispatchResult> {
  const now = new Date();
  const due = await prisma.webhookDelivery.findMany({
    where: { status: "pending", nextAttemptAt: { lte: now } },
    include: { subscription: true },
    orderBy: { nextAttemptAt: "asc" },
    take: batchSize,
  });

  const result: DispatchResult = { claimed: 0, delivered: 0, failed: 0, retrying: 0 };

  for (const d of due) {
    // claim ด้วยการเลื่อน nextAttemptAt ไปข้างหน้า กันไม่ให้รอบอื่นหยิบซ้ำ
    const claim = await prisma.webhookDelivery.updateMany({
      where: { id: d.id, status: "pending", nextAttemptAt: d.nextAttemptAt },
      data: { nextAttemptAt: new Date(Date.now() + CLAIM_LEASE_MS) },
    });
    if (claim.count === 0) continue;
    result.claimed++;

    const attempt = d.attempts + 1;
    const sub = d.subscription;

    if (!sub.active || !isUrlAllowed(sub.url, allowedDomains)) {
      await prisma.webhookDelivery.update({
        where: { id: d.id },
        data: { status: "failed", attempts: attempt, lastError: "subscription inactive or domain not allowed" },
      });
      result.failed++;
      continue;
    }

    const body = JSON.stringify(d.payload);
    const ts = Math.floor(Date.now() / 1000);
    try {
      const res = await fetch(sub.url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-event-id": String(d.id),
          "x-signature": signPayload(sub.secret, ts, body),
        },
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
      if (res.status >= 200 && res.status < 300) {
        await prisma.webhookDelivery.update({
          where: { id: d.id },
          data: { status: "delivered", attempts: attempt, responseStatus: res.status, deliveredAt: new Date(), lastError: null },
        });
        result.delivered++;
        continue;
      }
      await markRetryOrFail(d.id, attempt, `http ${res.status}`, res.status);
    } catch (err) {
      await markRetryOrFail(d.id, attempt, err instanceof Error ? err.message : "send failed", null);
    }
    const after = await prisma.webhookDelivery.findUnique({ where: { id: d.id }, select: { status: true } });
    if (after?.status === "failed") result.failed++;
    else result.retrying++;
  }
  return result;
}

async function markRetryOrFail(id: number, attempt: number, error: string, responseStatus: number | null) {
  if (attempt >= MAX_DELIVERY_ATTEMPTS) {
    await prisma.webhookDelivery.update({
      where: { id },
      data: { status: "failed", attempts: attempt, lastError: error, responseStatus },
    });
    return;
  }
  const delay = BACKOFF_MS[attempt - 1] ?? BACKOFF_MS[BACKOFF_MS.length - 1];
  await prisma.webhookDelivery.update({
    where: { id },
    data: {
      status: "pending",
      attempts: attempt,
      lastError: error,
      responseStatus,
      nextAttemptAt: new Date(Date.now() + delay),
    },
  });
}

export function startWebhookDispatcher(allowedDomains: string[], intervalMs: number) {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await dispatchDueDeliveries(allowedDomains);
    } catch (err) {
      console.error("webhook dispatcher error", err);
    } finally {
      running = false;
    }
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
