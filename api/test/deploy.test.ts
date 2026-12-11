import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { decryptSecret, encryptSecret, parseSecretKey } from "../src/lib/secretbox.js";
import { fingerprintOf, shQuote } from "../src/lib/deploy/ssh.js";
import { extractPlanned, listZip } from "../src/lib/deploy/archive.js";
import {
  allocatePort,
  ArchiveError,
  domainInZone,
  isValidHost,
  isValidSlug,
  newReleaseId,
  normalizeArchivePath,
  normalizeDomain,
  planArchive,
  type ArchiveEntryInfo,
} from "../src/lib/deploy/validate.js";

const LIMITS = { maxFiles: 100, maxUnpackedBytes: 1_000_000 };

function file(name: string, size = 10): ArchiveEntryInfo {
  return { name, size, isDirectory: false, isSymlink: false };
}

function rejects(fn: () => unknown, code: string) {
  assert.throws(fn, (err: unknown) => err instanceof ArchiveError && err.code === code, `expected ${code}`);
}

describe("secretbox", () => {
  const key = randomBytes(32);
  const b64 = key.toString("base64");

  test("round-trips and never stores plaintext", () => {
    const enc = encryptSecret("-----BEGIN OPENSSH PRIVATE KEY-----\nabc", key);
    assert.ok(enc.startsWith("v1:"));
    assert.ok(!enc.includes("OPENSSH"));
    assert.equal(decryptSecret(enc, key), "-----BEGIN OPENSSH PRIVATE KEY-----\nabc");
  });

  test("uses a fresh IV each time", () => {
    assert.notEqual(encryptSecret("same", key), encryptSecret("same", key));
  });

  test("fails with a wrong key or tampered payload", () => {
    const enc = encryptSecret("secret", key);
    assert.throws(() => decryptSecret(enc, randomBytes(32)));
    const parts = enc.split(":");
    parts[3] = Buffer.from("tampered").toString("base64");
    assert.throws(() => decryptSecret(parts.join(":"), key));
  });

  test("parseSecretKey requires exactly 32 bytes of base64", () => {
    assert.equal(parseSecretKey(b64).length, 32);
    assert.throws(() => parseSecretKey(undefined));
    assert.throws(() => parseSecretKey(randomBytes(16).toString("base64")));
  });
});

describe("input validators", () => {
  test("slug accepts safe names only", () => {
    for (const ok of ["demo", "my-site-2", "a"]) assert.ok(isValidSlug(ok), ok);
    for (const bad of ["Demo", "-lead", "has space", "../etc", "a/b", "", "x".repeat(41), "under_score"]) {
      assert.ok(!isValidSlug(bad), bad);
    }
  });

  test("host accepts hostnames and IPs, not shell metacharacters", () => {
    for (const ok of ["203.0.113.5", "srv-1.example.com", "localhost"]) assert.ok(isValidHost(ok), ok);
    for (const bad of ["a b", "a;b", "$(x)", "a..b", "-x", "", "a/b"]) assert.ok(!isValidHost(bad), bad);
  });

  test("normalizeDomain lowercases and rejects bad domains", () => {
    assert.equal(normalizeDomain(" App.Example.COM. "), "app.example.com");
    for (const bad of ["localhost", "a_b.example.com", "-a.example.com", "a.example.com/x", "a b.com", "", "a..com"]) {
      assert.equal(normalizeDomain(bad), null, bad);
    }
  });

  test("normalizeDomain converts Thai / IDN domains to Punycode", () => {
    const ascii = normalizeDomain("แม่น้ำหนึ่ง.com");
    assert.ok(ascii);
    assert.match(ascii!, /^xn--.+\.com$/);
    assert.equal(normalizeDomain(ascii!), ascii);
    assert.equal(normalizeDomain("WWW.แม่น้ำหนึ่ง.com"), `www.${ascii}`);
  });

  test("domainInZone matches the zone or its subdomains only", () => {
    assert.ok(domainInZone("example.com", "example.com"));
    assert.ok(domainInZone("a.b.example.com", "example.com"));
    assert.ok(!domainInZone("evilexample.com", "example.com"));
    assert.ok(!domainInZone("example.com.evil.net", "example.com"));
  });

  test("domainInZone matches Thai Unicode zone names against Punycode domains", () => {
    const ascii = normalizeDomain("แม่น้ำหนึ่ง.com")!;
    assert.ok(domainInZone("แม่น้ำหนึ่ง.com", "แม่น้ำหนึ่ง.com"));
    assert.ok(domainInZone(ascii, "แม่น้ำหนึ่ง.com"));
    assert.ok(domainInZone(`www.${ascii}`, "แม่น้ำหนึ่ง.com"));
    assert.ok(domainInZone("www.แม่น้ำหนึ่ง.com", ascii));
    assert.ok(!domainInZone("other.com", "แม่น้ำหนึ่ง.com"));
  });

  test("allocatePort picks the first free port and reports exhaustion", () => {
    assert.equal(allocatePort([], 4000, 4002), 4000);
    assert.equal(allocatePort([4000, 4001], 4000, 4002), 4002);
    assert.equal(allocatePort([4001], 4000, 4002), 4000);
    assert.equal(allocatePort([4000, 4001, 4002], 4000, 4002), null);
  });

  test("newReleaseId is a sortable UTC timestamp", () => {
    assert.equal(newReleaseId(new Date("2026-12-04T03:05:09Z")), "20261204030509");
    assert.ok(newReleaseId(new Date("2026-12-04T03:05:10Z")) > newReleaseId(new Date("2026-12-04T03:05:09Z")));
  });

  test("shQuote neutralises quotes", () => {
    assert.equal(shQuote("abc"), "'abc'");
    assert.equal(shQuote("a'b"), `'a'\\''b'`);
  });

  test("fingerprintOf looks like an OpenSSH SHA256 fingerprint", () => {
    const fp = fingerprintOf(Buffer.from("example host key"));
    assert.match(fp, /^SHA256:[A-Za-z0-9+/]{43}$/);
  });
});

describe("normalizeArchivePath", () => {
  test("accepts normal relative paths and unifies separators", () => {
    assert.equal(normalizeArchivePath("assets/app.js"), "assets/app.js");
    assert.equal(normalizeArchivePath("assets\\app.js"), "assets/app.js");
    assert.equal(normalizeArchivePath("./index.html"), "index.html");
  });

  test("rejects traversal, absolute paths, control characters and empties", () => {
    for (const bad of ["../x", "a/../../x", "/etc/passwd", "C:\\win\\x", "a\u0000b", "", "x".repeat(300)]) {
      assert.equal(normalizeArchivePath(bad), null, JSON.stringify(bad));
    }
  });
});

describe("planArchive", () => {
  test("accepts a static site and keeps paths", () => {
    const plan = planArchive([file("index.html"), file("css/app.css")], "static", LIMITS);
    assert.deepEqual(plan.files.map((f) => f.dest).sort(), ["css/app.css", "index.html"]);
    assert.equal(plan.totalBytes, 20);
  });

  test("strips a single wrapping folder such as dist/", () => {
    const plan = planArchive([file("dist/index.html"), file("dist/js/a.js")], "spa", LIMITS);
    assert.deepEqual(plan.files.map((f) => f.dest).sort(), ["index.html", "js/a.js"]);
  });

  test("does not strip when files also exist at the root", () => {
    const plan = planArchive([file("index.html"), file("assets/a.js")], "static", LIMITS);
    assert.deepEqual(plan.files.map((f) => f.dest).sort(), ["assets/a.js", "index.html"]);
  });

  test("ignores macOS and Windows junk files", () => {
    const plan = planArchive([file("index.html"), file("__MACOSX/._index.html"), file(".DS_Store"), file("Thumbs.db")], "static", LIMITS);
    assert.deepEqual(plan.files.map((f) => f.dest), ["index.html"]);
  });

  test("requires index.html for static/spa and server.js for nextjs", () => {
    rejects(() => planArchive([file("about.html")], "static", LIMITS), "missing_entry_file");
    rejects(() => planArchive([file("index.html")], "nextjs", LIMITS), "missing_entry_file");
    const ok = planArchive([file("server.js"), file(".next/server/a.js")], "nextjs", LIMITS);
    assert.equal(ok.files.length, 2);
  });

  test("rejects unsafe paths and symlinks", () => {
    rejects(() => planArchive([file("index.html"), file("../evil.txt")], "static", LIMITS), "unsafe_path");
    rejects(() => planArchive([file("index.html"), file("/etc/passwd")], "static", LIMITS), "unsafe_path");
    rejects(
      () => planArchive([file("index.html"), { name: "link", size: 0, isDirectory: false, isSymlink: true }], "static", LIMITS),
      "symlink_not_allowed",
    );
  });

  test("rejects secrets and git metadata", () => {
    rejects(() => planArchive([file("index.html"), file(".env")], "static", LIMITS), "forbidden_file");
    rejects(() => planArchive([file("index.html"), file("cfg/.env.production")], "static", LIMITS), "forbidden_file");
    rejects(() => planArchive([file("index.html"), file(".git/config")], "static", LIMITS), "forbidden_file");
  });

  test("enforces file count and unpacked size limits", () => {
    rejects(() => planArchive([file("index.html"), file("a"), file("b")], "static", { maxFiles: 2, maxUnpackedBytes: 1e6 }), "too_many_files");
    rejects(() => planArchive([file("index.html", 600), file("big.bin", 600)], "static", { maxFiles: 10, maxUnpackedBytes: 1000 }), "too_large_unpacked");
  });

  test("rejects an empty archive and duplicate destinations", () => {
    rejects(() => planArchive([], "static", LIMITS), "empty_archive");
    rejects(() => planArchive([{ name: "d/", size: 0, isDirectory: true, isSymlink: false }], "static", LIMITS), "empty_archive");
    rejects(() => planArchive([file("index.html"), file("index.html")], "static", LIMITS), "duplicate_path");
  });
});

// ---------- zip จริง ----------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** สร้าง zip แบบไม่บีบอัด (method 0) สำหรับทดสอบ — unixMode ใส่เพื่อจำลอง symlink (0o120777) */
function buildZip(entries: { name: string; data?: string; unixMode?: number }[]): Buffer {
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, "utf8");
    const data = Buffer.from(e.data ?? "", "utf8");
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    chunks.push(local, name, data);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE((3 << 8) | 20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(name.length, 28);
    cd.writeUInt32LE(((e.unixMode ?? 0o100644) << 16) >>> 0, 38);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, name);
    offset += local.length + name.length + data.length;
  }
  const cdBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, cdBuf, eocd]);
}

describe("zip reading", () => {
  async function withZip<T>(entries: Parameters<typeof buildZip>[0], fn: (path: string) => Promise<T>): Promise<T> {
    const dir = await mkdtemp(join(tmpdir(), "deploy-test-"));
    try {
      const path = join(dir, "t.zip");
      await writeFile(path, buildZip(entries));
      return await fn(path);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  test("lists entries with sizes and detects directories", async () => {
    await withZip(
      [{ name: "site/" }, { name: "site/index.html", data: "<h1>hi</h1>" }],
      async (path) => {
        const entries = await listZip(path, 100);
        assert.equal(entries.length, 2);
        assert.equal(entries[0]!.isDirectory, true);
        assert.equal(entries[1]!.name, "site/index.html");
        assert.equal(entries[1]!.size, 11);
        assert.equal(entries[1]!.isSymlink, false);
      },
    );
  });

  test("flags symlink entries", async () => {
    await withZip([{ name: "index.html", data: "x" }, { name: "link", data: "/etc/passwd", unixMode: 0o120777 }], async (path) => {
      const entries = await listZip(path, 100);
      assert.equal(entries.find((e) => e.name === "link")!.isSymlink, true);
      rejects(() => planArchive(entries, "static", LIMITS), "symlink_not_allowed");
    });
  });

  test("refuses an entry that tries to escape with ..", async () => {
    await withZip([{ name: "index.html", data: "x" }, { name: "../evil.txt", data: "boom" }], async (path) => {
      await assert.rejects(listZip(path, 100), (err: unknown) => err instanceof ArchiveError);
    });
  });

  test("rejects files that are not zips", async () => {
    const dir = await mkdtemp(join(tmpdir(), "deploy-test-"));
    try {
      const path = join(dir, "bad.zip");
      await writeFile(path, "this is not a zip");
      await assert.rejects(listZip(path, 100), (err: unknown) => err instanceof ArchiveError && err.code === "invalid_zip");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("streams planned files with their content and skips the rest", async () => {
    await withZip(
      [
        { name: "dist/index.html", data: "<h1>hello</h1>" },
        { name: "dist/app.js", data: "console.log(1)" },
        { name: "__MACOSX/._x", data: "junk" },
      ],
      async (path) => {
        const entries = await listZip(path, 100);
        const plan = planArchive(entries, "static", LIMITS);
        const wanted = new Map(plan.files.map((f) => [f.source, f]));
        const seen = new Map<string, string>();
        await extractPlanned(path, wanted, async (f, stream) => {
          const parts: Buffer[] = [];
          for await (const chunk of stream) parts.push(chunk as Buffer);
          seen.set(f.dest, Buffer.concat(parts).toString("utf8"));
        });
        assert.deepEqual([...seen.keys()].sort(), ["app.js", "index.html"]);
        assert.equal(seen.get("index.html"), "<h1>hello</h1>");
        assert.equal(seen.get("app.js"), "console.log(1)");
      },
    );
  });
});
