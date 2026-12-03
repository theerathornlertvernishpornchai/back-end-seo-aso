import type { z } from "zod";
import { unprocessable } from "./errors.js";

/** parse ด้วย zod แล้วแปลง error เป็น 422 รูปแบบเดียวกับ admin routes */
export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) {
    throw unprocessable(
      "validation failed",
      r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    );
  }
  return r.data;
}

export const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);
