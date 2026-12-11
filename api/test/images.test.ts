import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { splitNewImages, type StoredImage } from "../src/lib/images.js";

function img(storageKey: string, sourceUrl: string): StoredImage {
  return { storageKey, sourceUrl, mime: "image/webp", bytes: 1, width: 1, height: 1 };
}

describe("splitNewImages", () => {
  test("keeps everything when nothing is attached yet", () => {
    const stored = [img("a", "https://x/1.jpg"), img("b", "https://x/2.jpg")];
    const { fresh, duplicates } = splitNewImages(stored, []);
    assert.deepEqual(fresh.map((i) => i.storageKey), ["a", "b"]);
    assert.equal(duplicates.length, 0);
  });

  test("treats storage keys already on the story as duplicates", () => {
    const stored = [img("a", "https://x/1.jpg"), img("b", "https://x/2.jpg")];
    const { fresh, duplicates } = splitNewImages(stored, ["a"]);
    assert.deepEqual(fresh.map((i) => i.storageKey), ["b"]);
    assert.deepEqual(duplicates.map((i) => i.sourceUrl), ["https://x/1.jpg"]);
  });

  test("collapses identical content coming from different URLs in one batch", () => {
    const stored = [img("same", "https://cdn-a/1.jpg"), img("same", "https://cdn-b/1.jpg")];
    const { fresh, duplicates } = splitNewImages(stored, []);
    assert.equal(fresh.length, 1);
    assert.equal(fresh[0]!.sourceUrl, "https://cdn-a/1.jpg");
    assert.deepEqual(duplicates.map((i) => i.sourceUrl), ["https://cdn-b/1.jpg"]);
  });

  test("accepts an empty input", () => {
    const { fresh, duplicates } = splitNewImages([], ["a"]);
    assert.equal(fresh.length, 0);
    assert.equal(duplicates.length, 0);
  });
});
