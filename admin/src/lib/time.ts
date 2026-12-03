/**
 * เวลาไทย (สเปก §2.6) — แสดงใน Asia/Bangkok
 * - "relative": น้อยกว่า 24 ชม. แสดงเทียบกับตอนนี้, เกินนั้นแสดงวันที่
 * - "absolute": วันที่และเวลา เช่น 2 ธ.ค. 2569 18:05
 * - "full": ใช้ใน tooltip เช่น 2 ธันวาคม 2569 18:05:42 (UTC+7)
 *
 * หมายเหตุ: locale th-TH ใช้ปี พ.ศ. โดยค่าเริ่มต้น (⚑ OPEN ใน สเปก)
 */
const TZ = "Asia/Bangkok";

export type TimeMode = "relative" | "absolute" | "full";

export function formatThaiTime(iso: string | null | undefined, mode: TimeMode = "absolute"): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";

  const diffMs = Date.now() - date.getTime();
  const dayMs = 24 * 60 * 60 * 1000;

  if (mode === "relative" && diffMs >= 0 && diffMs < dayMs) {
    const minutes = Math.floor(diffMs / 60_000);
    const rtf = new Intl.RelativeTimeFormat("th", { numeric: "auto" });
    if (minutes < 1) return "เมื่อสักครู่";
    if (minutes < 60) return rtf.format(-minutes, "minute");
    return rtf.format(-Math.floor(minutes / 60), "hour");
  }

  if (mode === "full") {
    const full = new Intl.DateTimeFormat("th-TH", {
      timeZone: TZ,
      dateStyle: "long",
      timeStyle: "medium",
    }).format(date);
    return `${full} (UTC+7)`;
  }

  return new Intl.DateTimeFormat("th-TH", {
    timeZone: TZ,
    day: "numeric",
    month: "short",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}
