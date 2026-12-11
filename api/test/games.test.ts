import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { ArchiveError, type ArchiveEntryInfo } from "../src/lib/deploy/validate.js";
import {
  GAME_SLUG_RE,
  LocalGameStorage,
  planGameArchive,
  sha256OfFile,
  toConsumerGameDto,
  type GameRow,
  type GameVersionRow,
} from "../src/lib/games.js";

const limits = { maxFiles: 100, maxUnpackedBytes: 10_000_000 };
const file = (name: string, size = 10): ArchiveEntryInfo => ({ name, size, isDirectory: false, isSymlink: false });

describe("planGameArchive", () => {
  test("accepts a bundle with index.html at the root", () => {
    const plan = planGameArchive([file("index.html"), file("assets/a.png", 100)], limits);
    assert.deepEqual(plan, { fileCount: 2, unpackedBytes: 110, rootPrefix: "" });
  });

  test("reports the wrapping folder so consumers know where index.html lives", () => {
    const plan = planGameArchive([file("dist/index.html"), file("dist/assets/a.png")], limits);
    assert.equal(plan.rootPrefix, "dist/");
    assert.equal(plan.fileCount, 2);
  });

  test("accepts zips made by bsdtar (root './' entry and ./-prefixed names)", () => {
    const plan = planGameArchive(
      [{ name: "./", size: 0, isDirectory: true, isSymlink: false }, file("./index.html"), file("./assets/a.png")],
      limits,
    );
    assert.equal(plan.fileCount, 2);
    assert.equal(plan.rootPrefix, "");
  });

  test("rejects a bundle without index.html", () => {
    assert.throws(() => planGameArchive([file("game.js")], limits), (e: unknown) => e instanceof ArchiveError && e.code === "missing_entry_file");
  });

  test("rejects node_modules (source folder instead of a build)", () => {
    assert.throws(
      () => planGameArchive([file("index.html"), file("node_modules/phaser/x.js")], limits),
      (e: unknown) => e instanceof ArchiveError && e.code === "forbidden_file",
    );
  });

  test("rejects secrets and unsafe paths", () => {
    assert.throws(() => planGameArchive([file("index.html"), file(".env")], limits), ArchiveError);
    assert.throws(() => planGameArchive([file("index.html"), file("../evil.js")], limits), ArchiveError);
  });

  test("enforces the unpacked size limit", () => {
    assert.throws(
      () => planGameArchive([file("index.html", 6_000_000), file("big.bin", 6_000_000)], limits),
      (e: unknown) => e instanceof ArchiveError && e.code === "too_large_unpacked",
    );
  });
});

describe("GAME_SLUG_RE", () => {
  test("accepts lowercase slugs and rejects path-like or uppercase values", () => {
    assert.ok(GAME_SLUG_RE.test("chicken-market-run"));
    assert.ok(!GAME_SLUG_RE.test("Chicken"));
    assert.ok(!GAME_SLUG_RE.test("../etc"));
    assert.ok(!GAME_SLUG_RE.test("-leading"));
    assert.ok(!GAME_SLUG_RE.test(""));
  });
});

describe("LocalGameStorage", () => {
  let dir: string | undefined;
  after(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  test("stores a file once by hash and streams it back", async () => {
    dir = await mkdtemp(join(tmpdir(), "game-store-"));
    const src = join(dir, "src.zip");
    await writeFile(src, "zip-bytes");
    const sha = await sha256OfFile(src);
    const storage = new LocalGameStorage(join(dir, "games"));

    assert.equal(await storage.exists(sha), false);
    await storage.putFile(sha, src);
    await storage.putFile(sha, src); // ซ้ำได้ ไม่ error
    assert.equal(await storage.exists(sha), true);
    assert.equal(await storage.size(sha), 9);

    const chunks: Buffer[] = [];
    for await (const c of storage.openRead(sha) as Readable) chunks.push(c as Buffer);
    assert.equal(Buffer.concat(chunks).toString(), "zip-bytes");
    assert.equal((await readFile(src)).toString(), "zip-bytes");

    await storage.remove(sha);
    assert.equal(await storage.exists(sha), false);
  });

  test("refuses keys that are not a sha256", async () => {
    const storage = new LocalGameStorage(tmpdir());
    assert.equal(await storage.exists("../../etc/passwd"), false);
    assert.throws(() => storage.openRead("../../etc/passwd"), /invalid storage key/);
    await assert.rejects(storage.size("../../etc/passwd"), /invalid storage key/);
  });
});

describe("toConsumerGameDto", () => {
  const game: GameRow = {
    id: 1,
    slug: "chicken",
    title: "ไก่ข้ามถนน",
    description: null,
    tags: ["arcade", 5, "phaser"],
    status: "published",
    activeVersionId: 7,
    publishedAt: new Date("2026-12-04T00:00:00Z"),
    createdAt: new Date("2026-12-03T00:00:00Z"),
    updatedAt: new Date("2026-12-04T01:00:00Z"),
    category: { code: "games", name: "เกม" },
  };
  const active: GameVersionRow = {
    id: 7,
    version: 2,
    sha256: "a".repeat(64),
    bytes: 1000,
    fileCount: 12,
    unpackedBytes: 5000,
    rootPrefix: "dist/",
    notes: "internal note",
    createdAt: new Date("2026-12-04T00:30:00Z"),
  };

  test("exposes only the active version and a bundle url", () => {
    const dto = toConsumerGameDto(game, active, "https://api.example.com/");
    assert.equal(dto.bundle_url, "https://api.example.com/v1/games/chicken/bundle");
    assert.equal(dto.version.version, 2);
    assert.equal(dto.version.root_prefix, "dist/");
    assert.deepEqual(dto.tags, ["arcade", "phaser"]);
    assert.ok(!("notes" in dto.version));
    assert.ok(!("status" in dto));
  });
});
