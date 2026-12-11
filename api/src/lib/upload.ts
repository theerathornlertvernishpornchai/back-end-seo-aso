import { createWriteStream } from "node:fs";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { HttpError, unprocessable } from "./errors.js";

/** รับ body เป็น stream ลงไฟล์ชั่วคราว พร้อมนับไบต์จริง (ไม่เชื่อ content-length) */
export async function receiveToFile(source: Readable, dest: string, maxBytes: number): Promise<number> {
  let total = 0;
  const counter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      total += chunk.length;
      if (total > maxBytes) cb(new HttpError(413, "payload_too_large", `upload is larger than ${maxBytes} bytes`));
      else cb(null, chunk);
    },
  });
  await pipeline(source, counter, createWriteStream(dest, { mode: 0o600 }));
  if (total === 0) throw unprocessable("empty upload");
  return total;
}
