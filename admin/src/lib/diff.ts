/** diff ระดับบรรทัดด้วย LCS (สเปก §6.3 แท็บ Diff) — ไม่มี dependency เพิ่ม */

export type DiffOp = { type: "eq" | "add" | "del"; text: string };

export interface DiffResult {
  ops: DiffOp[];
  added: number;
  removed: number;
}

/** จำกัดขนาดตาราง DP กันค้างเมื่อเนื้อหายาวมาก (คืน null = ให้ UI บอกว่า diff ใหญ่เกินไป) */
const MAX_CELLS = 4_000_000;

export function diffLines(before: string, after: string): DiffResult | null {
  const a = before.split("\n");
  const b = after.split("\n");
  const n = a.length;
  const m = b.length;
  if ((n + 1) * (m + 1) > MAX_CELLS) return null;

  const w = m + 1;
  const dp = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * w + j] =
        a[i] === b[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
    }
  }

  const ops: DiffOp[] = [];
  let added = 0;
  let removed = 0;
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ type: "eq", text: a[i]! });
      i++;
      j++;
    } else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) {
      ops.push({ type: "del", text: a[i]! });
      removed++;
      i++;
    } else {
      ops.push({ type: "add", text: b[j]! });
      added++;
      j++;
    }
  }
  while (i < n) {
    ops.push({ type: "del", text: a[i]! });
    removed++;
    i++;
  }
  while (j < m) {
    ops.push({ type: "add", text: b[j]! });
    added++;
    j++;
  }
  return { ops, added, removed };
}
