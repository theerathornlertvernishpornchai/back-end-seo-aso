import type { StoryStatus } from "@prisma/client";
import { prisma, writeAudit } from "../db.js";
import { notFound } from "./errors.js";
import { assertEditable } from "./stories.js";
import { fetchAndStoreImages, splitNewImages, type ImageStorage } from "./images.js";

export interface ImageNote {
  source_url: string;
  reason: string;
}

export interface AttachImagesResult {
  story_id: number;
  story_status: StoryStatus;
  images_added: number;
  images_skipped: ImageNote[];
  images_failed: ImageNote[];
}

/**
 * ผูกรูปเพิ่มเข้า story ที่ยังเป็น draft
 * - URL ที่ผูกแล้วถูกข้ามก่อนดาวน์โหลด (already_attached)
 * - เนื้อไฟล์ที่ซ้ำกับรูปเดิมหรือซ้ำกันเองในชุดนี้ถูกข้ามหลังดาวน์โหลด (duplicate_content)
 * - story ที่ไม่ใช่ draft ไม่รับรูป (SPEC ข้อ 5: ล็อกรูปเมื่ออนุมัติแล้ว)
 */
export async function attachImagesToStory(input: {
  storyId: number;
  urls: string[];
  storage: ImageStorage;
  maxBytes: number;
  actor: { actorKeyId: number | null; actorAdminId: number | null };
  action: string;
}): Promise<AttachImagesResult> {
  const { storyId, actor, action } = input;
  const requested = [...new Set(input.urls)];

  // ตรวจก่อนดาวน์โหลด เพื่อไม่เขียนไฟล์ให้ story ที่ไม่ควรแก้แล้ว (ตรวจซ้ำใน transaction อีกครั้ง)
  const pre = await prisma.story.findUnique({
    where: { id: storyId },
    select: { status: true, images: { select: { sourceUrl: true } } },
  });
  if (!pre) throw notFound("story");
  assertEditable(pre.status);

  const attached = new Set(pre.images.map((i) => i.sourceUrl));
  const skipped: ImageNote[] = [];
  const toFetch: string[] = [];
  for (const url of requested) {
    if (attached.has(url)) skipped.push({ source_url: url, reason: "already_attached" });
    else toFetch.push(url);
  }

  const downloaded =
    toFetch.length > 0
      ? await fetchAndStoreImages(toFetch, input.storage, input.maxBytes)
      : { stored: [], failed: [] };

  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ status: StoryStatus }[]>`
      SELECT status FROM Story WHERE id = ${storyId} FOR UPDATE
    `;
    const row = rows[0];
    if (!row) throw notFound("story");
    assertEditable(row.status);

    const existing = await tx.image.findMany({ where: { storyId }, select: { storageKey: true } });
    const { fresh, duplicates } = splitNewImages(
      downloaded.stored,
      existing.map((i) => i.storageKey),
    );
    for (const img of duplicates) {
      skipped.push({ source_url: img.sourceUrl, reason: "duplicate_content" });
    }

    if (fresh.length > 0) {
      await tx.image.createMany({
        data: fresh.map((img) => ({
          storyId,
          storageKey: img.storageKey,
          sourceUrl: img.sourceUrl,
          mime: img.mime,
          bytes: img.bytes,
          width: img.width,
          height: img.height,
        })),
      });
    }

    await writeAudit(tx, {
      ...actor,
      action,
      entityType: "story",
      entityId: storyId,
      detail: {
        requested: requested.length,
        added: fresh.length,
        skipped: skipped.length,
        failed: downloaded.failed.length,
      },
    });

    return {
      story_id: storyId,
      story_status: row.status,
      images_added: fresh.length,
      images_skipped: skipped,
      images_failed: downloaded.failed.map((f) => ({ source_url: f.sourceUrl, reason: f.reason })),
    };
  });
}
