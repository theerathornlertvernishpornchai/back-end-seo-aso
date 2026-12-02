// End-to-end smoke test กับ API ที่รันอยู่ (ต้องมี admin key)
//   ADMIN_KEY=nik_... npm run smoke
import { createServer } from "node:http";
import { createHmac, randomUUID } from "node:crypto";

const BASE = process.env.BASE_URL ?? "http://127.0.0.1:3000";
const ADMIN = process.env.ADMIN_KEY;
const RECEIVER_PORT = Number(process.env.RECEIVER_PORT ?? 4100);
if (!ADMIN) {
  console.error("set ADMIN_KEY to an admin API key");
  process.exit(1);
}

const run = randomUUID().slice(0, 8);
const cat = `tech-${run}`;
const agentCode = `moji-${run}`;
let failures = 0;

function check(label, ok, extra) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) {
    failures++;
    if (extra !== undefined) console.log("      ", JSON.stringify(extra));
  }
}

async function call(method, path, key, body, headers = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(key ? { "x-api-key": key } : {}),
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = text;
  try {
    data = JSON.parse(text);
  } catch {}
  return { status: res.status, data, headers: res.headers };
}

// ---- webhook receiver (ตรวจลายเซ็นฝั่งผู้รับ) ----
const received = [];
const receiver = createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    received.push({ headers: req.headers, body: raw });
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("ok");
  });
});
await new Promise((r) => receiver.listen(RECEIVER_PORT, "127.0.0.1", r));

try {
  // ---- setup ----
  const c1 = await call("POST", "/v1/admin/categories", ADMIN, { code: cat, name: "เทคโนโลยี" });
  check("create category", c1.status === 201, c1);

  const a1 = await call("POST", "/v1/admin/agents", ADMIN, { code: agentCode, name: "Moji test" });
  check("create agent", a1.status === 201, a1);

  const ik = await call("POST", "/v1/admin/api-keys", ADMIN, { name: "ingest", role: "ingest", agent_code: agentCode });
  check("create ingest key", ik.status === 201 && ik.data.api_key?.startsWith("nik_"), ik);
  const INGEST = ik.data.api_key;

  const con = await call("POST", "/v1/admin/consumers", ADMIN, { name: `Web A ${run}` });
  check("create consumer", con.status === 201, con);
  const consumerId = con.data.id;

  const set = await call("PUT", `/v1/admin/consumers/${consumerId}/categories`, ADMIN, { category_codes: [cat] });
  check("grant consumer category", set.status === 200, set);

  const ck = await call("POST", "/v1/admin/api-keys", ADMIN, { name: "web a", role: "consumer", consumer_id: consumerId });
  check("create consumer key", ck.status === 201, ck);
  const CONSUMER = ck.data.api_key;

  const con2 = await call("POST", "/v1/admin/consumers", ADMIN, { name: `Web B ${run}` });
  const ck2 = await call("POST", "/v1/admin/api-keys", ADMIN, { name: "web b", role: "consumer", consumer_id: con2.data.id });
  const CONSUMER_NO_ACCESS = ck2.data.api_key;

  // ---- ingest ----
  const base = {
    agent_id: agentCode,
    category: cat,
    language: "th",
    tags: ["ai"],
    published_at: "2026-12-02T10:00:00+07:00",
  };

  const itemA = await call("POST", "/v1/ingest", INGEST, {
    ...base,
    title: "นายกฯ เปิดงานแถลงนโยบายเศรษฐกิจปีใหม่",
    body: "เนื้อหาข่าวหลักจากสำนักข่าว A",
    summary: "สรุป A",
    image_urls: ["http://127.0.0.1/should-be-blocked.jpg"],
    source_name: "สำนักข่าว A",
    source_url: "https://news.example.com/a?utm_source=x",
    external_id: `${agentCode}:a1`,
  });
  check("ingest item A -> 201 created", itemA.status === 201 && itemA.data.outcome === "created", itemA);
  check("unsafe image URL reported as failed, not stored", itemA.data.images_failed?.length === 1 && itemA.data.images_stored === 0, itemA.data);
  const storyId = itemA.data.story_id;

  const dup = await call("POST", "/v1/ingest", INGEST, {
    ...base,
    title: "หัวข้ออื่น",
    body: "x",
    source_name: "s",
    source_url: "https://news.example.com/other",
    external_id: `${agentCode}:a1`,
  });
  check("duplicate external_id -> 409", dup.status === 409 && dup.data.error === "duplicate_external_id", dup);

  const itemB = await call("POST", "/v1/ingest", INGEST, {
    ...base,
    title: "หัวข้อที่ต่างออกไป เรื่องอื่นทั้งหมด",
    body: "ข้อมูลเพิ่มเติมจากสำนักข่าว B",
    source_name: "สำนักข่าว B",
    source_url: "https://news.example.com/a?fbclid=zzz",
    external_id: `${agentCode}:b1`,
  });
  check("same normalized URL -> merged into A", itemB.status === 201 && itemB.data.outcome === "merged" && itemB.data.story_id === storyId && itemB.data.match_reason === "same_url", itemB.data);

  const itemC = await call("POST", "/v1/ingest", INGEST, {
    ...base,
    title: "นายกฯ เปิดงานแถลงนโยบายเศรษฐกิจปี 2027",
    body: "ข้อมูลจากสำนักข่าว C",
    source_name: "สำนักข่าว C",
    source_url: "https://other.example.com/c",
    external_id: `${agentCode}:c1`,
  });
  check("similar title -> merged into A", itemC.status === 201 && itemC.data.outcome === "merged" && itemC.data.story_id === storyId && itemC.data.match_reason === "similar_title", itemC.data);

  const badCat = await call("POST", "/v1/ingest", INGEST, {
    ...base,
    category: "no-such-category",
    title: "t",
    body: "b",
    source_name: "s",
    source_url: "https://x.example.com/1",
    external_id: `${agentCode}:bad`,
  });
  check("unknown category -> 422", badCat.status === 422, badCat);

  const wrongAgent = await call("POST", "/v1/ingest", INGEST, {
    ...base,
    agent_id: "someone-else",
    title: "t",
    body: "b",
    source_name: "s",
    source_url: "https://x.example.com/2",
    external_id: `${agentCode}:wrong`,
  });
  check("agent_id mismatch -> 403", wrongAgent.status === 403, wrongAgent);

  const noKey = await call("POST", "/v1/ingest", undefined, { ...base });
  check("ingest without key -> 401", noKey.status === 401, noKey);

  const consumerTryIngest = await call("POST", "/v1/ingest", CONSUMER, { ...base });
  check("consumer key cannot ingest -> 403", consumerTryIngest.status === 403, consumerTryIngest);

  // ---- review ----
  const list = await call("GET", `/v1/admin/stories?status=draft`, ADMIN);
  check("admin lists draft story", list.status === 200 && list.data.some((s) => s.id === storyId), list.status);

  const detail = await call("GET", `/v1/admin/stories/${storyId}`, ADMIN);
  check("admin sees 3 raw items + 3 sources", detail.data.raw_items?.length === 3 && detail.data.sources?.length === 3, detail.data);

  const patch = await call("PATCH", `/v1/admin/stories/${storyId}`, ADMIN, { title: "นายกฯ เปิดงานแถลงนโยบายเศรษฐกิจปี 2027 (แก้ไข)" });
  check("edit draft title", patch.status === 200 && patch.data.title.includes("(แก้ไข)"), patch);

  const feedBeforePublish = await call("GET", "/v1/feed", CONSUMER);
  check("feed empty before publish", feedBeforePublish.status === 200 && feedBeforePublish.data.items.length === 0, feedBeforePublish.data);

  const approve = await call("POST", `/v1/admin/stories/${storyId}/approve`, ADMIN);
  check("approve draft -> approved", approve.status === 200 && approve.data.status === "approved", approve.data);

  const approveAgain = await call("POST", `/v1/admin/stories/${storyId}/approve`, ADMIN);
  check("approve again -> 409", approveAgain.status === 409, approveAgain.data);

  const editApproved = await call("PATCH", `/v1/admin/stories/${storyId}`, ADMIN, { title: "x" });
  check("edit approved story -> 409", editApproved.status === 409, editApproved.data);

  // ---- webhook subscription ----
  const sub = await call("POST", "/v1/admin/webhook-subscriptions", ADMIN, {
    consumer_id: consumerId,
    category_code: cat,
    url: `http://localhost:${RECEIVER_PORT}/hook`,
  });
  check("create webhook subscription (localhost allowed)", sub.status === 201 && sub.data.secret, sub.data);
  const secret = sub.data.secret;

  const badSub = await call("POST", "/v1/admin/webhook-subscriptions", ADMIN, {
    consumer_id: consumerId,
    category_code: cat,
    url: "https://evil.example.org/hook",
  });
  check("webhook to non-allowlisted domain -> 422", badSub.status === 422, badSub.data);

  const publish = await call("POST", `/v1/admin/stories/${storyId}/publish`, ADMIN);
  check("publish approved -> published + 1 delivery", publish.status === 200 && publish.data.status === "published" && publish.data.webhook_deliveries_enqueued === 1, publish.data);

  // ---- pull API ----
  const feed = await call("GET", "/v1/feed", CONSUMER);
  const item = feed.data.items?.find((s) => s.id === storyId);
  check("feed contains published story", feed.status === 200 && !!item, feed.data);
  check("story has 3 sources and merged body", item?.sources.length === 3 && item?.body.includes("เพิ่มเติมจาก"), item);

  const etag = feed.headers.get("etag");
  const notModified = await call("GET", "/v1/feed", CONSUMER, undefined, { "if-none-match": etag });
  check("feed ETag -> 304 when unchanged", notModified.status === 304, notModified.status);

  const one = await call("GET", `/v1/stories/${storyId}`, CONSUMER);
  check("consumer reads story by id", one.status === 200 && one.data.id === storyId, one.status);

  const hidden = await call("GET", `/v1/stories/${storyId}`, CONSUMER_NO_ACCESS);
  check("consumer without category gets 404", hidden.status === 404, hidden.status);

  const forbiddenCat = await call("GET", "/v1/feed?category=other-cat", CONSUMER);
  check("feed for unauthorized category -> 403", forbiddenCat.status === 403, forbiddenCat.data);

  const badCursor = await call("GET", "/v1/feed?cursor=%%%", CONSUMER);
  check("bad cursor -> 400", badCursor.status === 400, badCursor.data);

  const lockedEdit = await call("PATCH", `/v1/admin/stories/${storyId}`, ADMIN, { title: "x" });
  check("edit published story -> 409", lockedEdit.status === 409, lockedEdit.data);

  const reject = await call("POST", `/v1/admin/stories/${storyId}/reject`, ADMIN, { reason: "x" });
  check("reject published -> 409", reject.status === 409, reject.data);

  // ---- webhook delivery + signature ----
  let delivered = null;
  for (let i = 0; i < 30 && !delivered; i++) {
    if (received.length > 0) delivered = received[0];
    else await new Promise((r) => setTimeout(r, 1000));
  }
  check("webhook delivered to receiver within 30s", !!delivered);
  if (delivered) {
    const sigHeader = delivered.headers["x-signature"] ?? "";
    const m = /^t=(\d+),v1=([a-f0-9]{64})$/.exec(sigHeader);
    const expected = m && createHmac("sha256", secret).update(`${m[1]}.${delivered.body}`).digest("hex");
    check("webhook signature verifies with subscription secret", !!m && m[2] === expected, sigHeader);
    const payload = JSON.parse(delivered.body);
    check("webhook payload event = story.published", payload.event === "story.published" && payload.story.id === storyId, payload.event);
    check("webhook has X-Event-Id", !!delivered.headers["x-event-id"]);
  }

  const deliveries = await call("GET", "/v1/admin/webhook-deliveries?status=delivered", ADMIN);
  check("delivery recorded as delivered", deliveries.status === 200 && deliveries.data.length >= 1, deliveries.status);

  // ---- revocation ----
  const revoke = await call("POST", `/v1/admin/api-keys/${ik.data.id}/revoke`, ADMIN);
  check("revoke ingest key", revoke.status === 200 && !!revoke.data.revoked_at, revoke.data);
  const afterRevoke = await call("POST", "/v1/ingest", INGEST, { ...base, title: "t", body: "b", source_name: "s", source_url: "https://x.example.com/9", external_id: `${agentCode}:z` });
  check("revoked key -> 401", afterRevoke.status === 401, afterRevoke.data);

  const health = await call("GET", "/health");
  check("health ok", health.status === 200 && health.data.db === "ok", health.data);
} finally {
  receiver.close();
}

console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
