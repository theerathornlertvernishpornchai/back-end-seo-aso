import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { normalizeUrl, contentHash, titleSimilarity } from "../src/lib/text.js";
import { isUrlAllowed, signPayload } from "../src/lib/webhooks.js";
import { isSafeRemoteUrl } from "../src/lib/images.js";
import {
  assertTransition,
  assertEditable,
  canMergeBody,
  mergeBody,
  TITLE_SIMILARITY_THRESHOLD,
} from "../src/lib/stories.js";
import { loadEnv } from "../src/config.js";
import { generateApiKey, hashApiKey } from "../src/auth.js";

describe("normalizeUrl", () => {
  test("drops tracking params, fragment, default port and trailing slash", () => {
    assert.equal(
      normalizeUrl("HTTPS://News.Example.com:443/a/b/?utm_source=x&id=2&fbclid=abc#top"),
      "https://news.example.com/a/b?id=2",
    );
  });

  test("sorts remaining query params so equal URLs match", () => {
    assert.equal(normalizeUrl("https://x.test/p?b=2&a=1"), normalizeUrl("https://x.test/p?a=1&b=2"));
  });

  test("rejects non-http(s) schemes", () => {
    assert.throws(() => normalizeUrl("ftp://example.com/file"));
  });
});

describe("contentHash", () => {
  test("ignores case, punctuation and whitespace differences", () => {
    assert.equal(contentHash("Hello, World!", "Some  body"), contentHash("hello world", "some body"));
  });
});

describe("titleSimilarity", () => {
  test("near-identical Thai headlines pass the threshold", () => {
    const a = "นายกฯ เปิดงานแถลงนโยบายเศรษฐกิจปีใหม่";
    const b = "นายกฯ เปิดงานแถลงนโยบายเศรษฐกิจปี 2027";
    assert.ok(titleSimilarity(a, b) >= TITLE_SIMILARITY_THRESHOLD);
  });

  test("unrelated headlines stay below the threshold", () => {
    assert.ok(titleSimilarity("ราคาทองคำพุ่งขึ้นวันนี้", "ทีมชาติไทยชนะเกมนัดแรก") < TITLE_SIMILARITY_THRESHOLD);
  });

  test("identical strings score 1", () => {
    assert.equal(titleSimilarity("abc def", "abc def"), 1);
  });
});

describe("webhooks", () => {
  test("domain allowlist matches exact host and subdomains only", () => {
    const allow = ["example.com"];
    assert.equal(isUrlAllowed("https://example.com/hook", allow), true);
    assert.equal(isUrlAllowed("https://api.example.com/hook", allow), true);
    assert.equal(isUrlAllowed("https://evilexample.com/hook", allow), false);
    assert.equal(isUrlAllowed("http://example.com/hook", allow), false);
  });

  test("http is only allowed for localhost", () => {
    assert.equal(isUrlAllowed("http://localhost:4000/hook", ["localhost"]), true);
  });

  test("signature is t=<ts>,v1=HMAC_SHA256(secret, '<ts>.<body>')", () => {
    const sig = signPayload("s3cret", 1700000000, '{"a":1}');
    const expected = createHmac("sha256", "s3cret").update('1700000000.{"a":1}').digest("hex");
    assert.equal(sig, `t=1700000000,v1=${expected}`);
  });
});

describe("images", () => {
  test("blocks localhost, private ranges and non-http schemes", () => {
    assert.equal(isSafeRemoteUrl("http://localhost/a.jpg"), false);
    assert.equal(isSafeRemoteUrl("http://127.0.0.1/a.jpg"), false);
    assert.equal(isSafeRemoteUrl("http://192.168.1.5/a.jpg"), false);
    assert.equal(isSafeRemoteUrl("http://172.20.0.1/a.jpg"), false);
    assert.equal(isSafeRemoteUrl("file:///etc/passwd"), false);
    assert.equal(isSafeRemoteUrl("https://fcc.example.com/a.jpg"), true);
    assert.equal(isSafeRemoteUrl("https://cdn.example.com/a.jpg"), true);
  });
});

describe("story state machine", () => {
  test("approve only from draft", () => {
    assert.doesNotThrow(() => assertTransition("draft", "approve"));
    assert.throws(() => assertTransition("approved", "approve"));
    assert.throws(() => assertTransition("published", "approve"));
  });

  test("publish only from approved", () => {
    assert.doesNotThrow(() => assertTransition("approved", "publish"));
    assert.throws(() => assertTransition("draft", "publish"));
  });

  test("unpublish only from published back to approved queue", () => {
    assert.doesNotThrow(() => assertTransition("published", "unpublish"));
    assert.throws(() => assertTransition("approved", "unpublish"));
    assert.throws(() => assertTransition("draft", "unpublish"));
  });

  test("reject from draft or approved, not from published", () => {
    assert.doesNotThrow(() => assertTransition("draft", "reject"));
    assert.doesNotThrow(() => assertTransition("approved", "reject"));
    assert.throws(() => assertTransition("published", "reject"));
  });

  test("editing is allowed only in draft", () => {
    assert.doesNotThrow(() => assertEditable("draft"));
    assert.throws(() => assertEditable("approved"));
  });
});

describe("mergeBody", () => {
  test("appends new source text once", () => {
    const merged = mergeBody("เนื้อหาหลัก", "เนื้อหาเพิ่มเติม", "สำนักข่าว B");
    assert.match(merged, /เนื้อหาหลัก/);
    assert.match(merged, /เพิ่มเติมจาก สำนักข่าว B/);
    assert.equal(mergeBody(merged, "เนื้อหาเพิ่มเติม", "สำนักข่าว B"), merged);
  });
});

describe("canMergeBody", () => {
  test("only draft stories accept merged body text from ingest", () => {
    assert.equal(canMergeBody("draft"), true);
    assert.equal(canMergeBody("approved"), false);
    assert.equal(canMergeBody("published"), false);
    assert.equal(canMergeBody("rejected"), false);
  });
});

describe("api keys", () => {
  test("generated keys are prefixed and hash deterministically", () => {
    const { plaintext, hash } = generateApiKey();
    assert.ok(plaintext.startsWith("nik_"));
    assert.equal(hashApiKey(plaintext), hash);
    assert.equal(hash.length, 64);
  });
});

describe("config", () => {
  test("requires DATABASE_URL", () => {
    assert.throws(() => loadEnv({}), /DATABASE_URL/);
  });

  test("parses webhook domain allowlist", () => {
    const env = loadEnv({ DATABASE_URL: "mysql://x", WEBHOOK_ALLOWED_DOMAINS: " Example.com, ,hooks.test " });
    assert.deepEqual(env.webhookAllowedDomains, ["example.com", "hooks.test"]);
    assert.equal(env.PORT, 3000);
  });
});
