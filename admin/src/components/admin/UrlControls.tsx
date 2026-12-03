import type { ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { cx } from "../ui";

/** แท็บที่เก็บสถานะใน URL (?tab=) เพื่อแชร์ลิงก์ได้ (สเปก §6.2) */
export function UrlTabs({
  param = "tab",
  tabs,
  fallback,
}: {
  param?: string;
  tabs: { key: string; label: ReactNode }[];
  fallback: string;
}) {
  const [params] = useSearchParams();
  const current = params.get(param);
  const active = tabs.some((t) => t.key === current) ? current! : fallback;
  return <TabList param={param} tabs={tabs} active={active} />;
}

function TabList({ param, tabs, active }: { param: string; tabs: { key: string; label: ReactNode }[]; active: string }) {
  const [, setParams] = useSearchParams();
  return (
    <div role="tablist" className="flex gap-1 border-b border-border px-3">
      {tabs.map((t) => {
        const selected = t.key === active;
        return (
          <button
            key={t.key}
            role="tab"
            type="button"
            aria-selected={selected}
            onClick={() =>
              setParams((p) => {
                const next = new URLSearchParams(p);
                next.set(param, t.key);
                return next;
              })
            }
            className={cx(
              "-mb-px border-b-2 px-3 py-2.5 text-sm font-medium",
              selected ? "border-primary text-primary" : "border-transparent text-muted hover:text-text",
            )}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

/** ปุ่มกรองสถานะแบบ chip อ่านจาก/เขียนลง URL */
export function UrlFilter({
  param = "status",
  options,
  label,
}: {
  param?: string;
  options: { value: string; label: string }[];
  label: string;
}) {
  const [params, setParams] = useSearchParams();
  const current = params.get(param) ?? "";
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {[{ value: "", label: "ทั้งหมด" }, ...options].map((o) => {
        const selected = current === o.value;
        return (
          <button
            key={o.value || "all"}
            type="button"
            aria-pressed={selected}
            onClick={() =>
              setParams((p) => {
                const next = new URLSearchParams(p);
                if (o.value) next.set(param, o.value);
                else next.delete(param);
                return next;
              })
            }
            className={cx(
              "h-8 rounded-full border px-3 text-xs font-medium",
              selected ? "border-primary bg-primary-soft text-primary" : "border-border text-muted hover:bg-surface-2",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
