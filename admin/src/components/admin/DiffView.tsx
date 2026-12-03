import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { diffLines } from "../../lib/diff";
import { cx } from "../ui";
import { EmptyState } from "./states";

/** แสดงความต่างของข้อความ: ใช้สัญลักษณ์ + ตัวอักษร (ไม่พึ่งสีอย่างเดียว) */
export function DiffBlock({ label, before, after }: { label: string; before: string; after: string }) {
  const { t } = useTranslation();
  const result = useMemo(() => diffLines(before, after), [before, after]);

  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{label}</h3>
        {result && (
          <p className="flex gap-3 text-xs text-muted tabular-nums">
            <span>
              + {result.added} {t("page.storiesReview.diff.added")}
            </span>
            <span>
              − {result.removed} {t("page.storiesReview.diff.removed")}
            </span>
          </p>
        )}
      </div>
      {result === null ? (
        <p className="rounded-md bg-surface-2 px-3 py-2 text-sm text-muted">{t("page.storiesReview.diff.tooLarge")}</p>
      ) : result.added === 0 && result.removed === 0 ? (
        <p className="rounded-md bg-surface-2 px-3 py-2 text-sm text-muted">{t("page.storiesReview.diff.same")}</p>
      ) : (
        <div className="max-h-96 overflow-auto rounded-md border border-border font-mono text-[13px] leading-6">
          {result.ops.map((op, idx) => (
            <div
              key={idx}
              className={cx(
                "flex gap-2 px-3 whitespace-pre-wrap break-words",
                op.type === "add" && "bg-[color-mix(in_srgb,var(--success)_12%,transparent)]",
                op.type === "del" && "bg-[color-mix(in_srgb,var(--danger)_12%,transparent)] line-through decoration-danger/60",
              )}
            >
              <span aria-label={t(`page.storiesReview.diff.${op.type}`)} className="w-3 shrink-0 select-none text-muted">
                {op.type === "add" ? "+" : op.type === "del" ? "−" : " "}
              </span>
              <span className="min-w-0">{op.text || " "}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** แท็บ Diff: เทียบกับต้นฉบับ (raw item แรก) — ถ้าไม่มีต้นฉบับแจ้งให้ทราบ */
export function StoryDiff({
  original,
  current,
}: {
  original: { title: string; summary: string | null; body: string } | null;
  current: { title: string; summary: string | null; body: string };
}) {
  const { t } = useTranslation();
  if (!original) return <EmptyState title={t("page.storiesReview.diff.noOriginal")} />;
  return (
    <div className="flex flex-col gap-6 p-5">
      <p className="text-xs text-muted">{t("page.storiesReview.diff.legend")}</p>
      <DiffBlock label={t("page.storiesReview.fields.title")} before={original.title} after={current.title} />
      <DiffBlock label={t("page.storiesReview.fields.summary")} before={original.summary ?? ""} after={current.summary ?? ""} />
      <DiffBlock label={t("page.storiesReview.fields.body")} before={original.body} after={current.body} />
    </div>
  );
}
