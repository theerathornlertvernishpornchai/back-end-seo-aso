import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { planMetadataFill } from "../src/lib/stories.js";
import { ingestMetadataSchema } from "../src/routes/ingest.js";

describe("planMetadataFill", () => {
  test("fills both fields when the story has neither", () => {
    const plan = planMetadataFill({ summary: null, tags: [] }, { summary: "สรุป", tags: ["ai", "startup"] });
    assert.deepEqual(plan.data, { summary: "สรุป", tags: ["ai", "startup"] });
    assert.deepEqual(plan.updated, ["summary", "tags"]);
    assert.deepEqual(plan.skipped, []);
  });

  test("treats a blank summary as empty", () => {
    const plan = planMetadataFill({ summary: "   ", tags: [] }, { summary: "สรุป" });
    assert.deepEqual(plan.updated, ["summary"]);
  });

  test("never overwrites an existing summary", () => {
    const plan = planMetadataFill({ summary: "คนแก้ไว้", tags: [] }, { summary: "ของบอท" });
    assert.deepEqual(plan.data, {});
    assert.deepEqual(plan.updated, []);
    assert.deepEqual(plan.skipped, [{ field: "summary", reason: "already_set" }]);
  });

  test("never overwrites existing tags", () => {
    const plan = planMetadataFill({ summary: null, tags: ["เดิม"] }, { tags: ["ใหม่"] });
    assert.deepEqual(plan.data, {});
    assert.deepEqual(plan.skipped, [{ field: "tags", reason: "already_set" }]);
  });

  test("fills only the empty field and reports the other as skipped", () => {
    const plan = planMetadataFill({ summary: "มีแล้ว", tags: [] }, { summary: "ใหม่", tags: ["a"] });
    assert.deepEqual(plan.data, { tags: ["a"] });
    assert.deepEqual(plan.updated, ["tags"]);
    assert.deepEqual(plan.skipped, [{ field: "summary", reason: "already_set" }]);
  });

  test("does not touch a field that was not sent", () => {
    const plan = planMetadataFill({ summary: null, tags: [] }, { tags: ["a"] });
    assert.deepEqual(plan.data, { tags: ["a"] });
    assert.deepEqual(plan.skipped, []);
  });

  test("drops duplicate tags case-insensitively, keeping the first spelling and order", () => {
    const plan = planMetadataFill({ summary: null, tags: [] }, { tags: ["AI", "ai", "Startup", "AI"] });
    assert.deepEqual(plan.data.tags, ["AI", "Startup"]);
  });

  test("tolerates a malformed stored tags value", () => {
    assert.deepEqual(planMetadataFill({ summary: null, tags: null }, { tags: ["a"] }).updated, ["tags"]);
    assert.deepEqual(planMetadataFill({ summary: null, tags: [""] }, { tags: ["a"] }).updated, ["tags"]);
  });
});

describe("ingestMetadataSchema", () => {
  test("accepts summary only, tags only, or both", () => {
    assert.ok(ingestMetadataSchema.safeParse({ external_id: "m:1", summary: "x" }).success);
    assert.ok(ingestMetadataSchema.safeParse({ external_id: "m:1", tags: ["a"] }).success);
    assert.ok(ingestMetadataSchema.safeParse({ external_id: "m:1", summary: "x", tags: ["a"] }).success);
  });

  test("requires at least one of summary / tags", () => {
    assert.equal(ingestMetadataSchema.safeParse({ external_id: "m:1" }).success, false);
  });

  test("rejects empty or oversized values", () => {
    assert.equal(ingestMetadataSchema.safeParse({ external_id: "m:1", summary: "   " }).success, false);
    assert.equal(ingestMetadataSchema.safeParse({ external_id: "m:1", tags: [] }).success, false);
    assert.equal(ingestMetadataSchema.safeParse({ external_id: "m:1", summary: "x".repeat(2001) }).success, false);
    assert.equal(
      ingestMetadataSchema.safeParse({ external_id: "m:1", tags: Array.from({ length: 21 }, (_, i) => `t${i}`) }).success,
      false,
    );
  });

  test("requires external_id", () => {
    assert.equal(ingestMetadataSchema.safeParse({ summary: "x" }).success, false);
  });
});
