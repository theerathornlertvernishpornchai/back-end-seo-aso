import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { AlertTriangle, FileText, Inbox, KeyRound, Webhook, Copy } from "lucide-react";
import { PageHeader } from "../components/admin/PageHeader";
import { NeedApiKey, PendingApi } from "../components/admin/states";
import { Card, cx } from "../components/ui";
import { useHasApiKey, useNavCounts } from "../lib/queries";

const RANGES = ["today", "7d"] as const;
type Range = (typeof RANGES)[number];

/**
 * Dashboard (สเปก §6.1): KPI จริงที่หาได้จาก endpoint ที่มี (draft, webhook failed)
 * ที่เหลือเป็น "—" จนกว่า backend จะมี /v1/admin/dashboard
 */
export function DashboardPage() {
  const { t } = useTranslation();
  const hasKey = useHasApiKey();
  const counts = useNavCounts();
  const [params, setParams] = useSearchParams();
  const range: Range = params.get("range") === "7d" ? "7d" : "today";

  const setRange = (r: Range) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      next.set("range", r);
      return next;
    });

  const draftCount = counts.data?.reviewQueue ?? null;
  const webhookFailed = counts.data?.webhookFailures ?? null;

  return (
    <>
      <PageHeader
        title={t("page.dashboard.title")}
        description={t("page.dashboard.description")}
        actions={
          <div role="group" aria-label={t("page.dashboard.range.today")} className="inline-flex rounded-md border border-border bg-surface p-0.5">
            {RANGES.map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={range === r}
                onClick={() => setRange(r)}
                className={cx(
                  "h-8 rounded px-3 text-sm font-medium",
                  range === r ? "bg-primary-soft text-primary" : "text-muted hover:text-text",
                )}
              >
                {t(`page.dashboard.range.${r}`)}
              </button>
            ))}
          </div>
        }
      />

      {!hasKey ? (
        <Card>
          <NeedApiKey />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <Kpi
            icon={<FileText className="size-4" aria-hidden />}
            label={t("page.dashboard.kpi.draftStories")}
            value={draftCount}
            tone="warning"
            href="/admin/stories/review"
          />
          <Kpi icon={<Inbox className="size-4" aria-hidden />} label={t("page.dashboard.kpi.rawItems")} value={null} />
          <Kpi icon={<Copy className="size-4" aria-hidden />} label={t("page.dashboard.kpi.duplicates")} value={null} href="/admin/raw-items?status=duplicate,merged" />
          <Kpi
            icon={<AlertTriangle className="size-4" aria-hidden />}
            label={t("page.dashboard.kpi.ingestFailed")}
            value={null}
            hint={t("page.dashboard.kpi.hint24h")}
            href="/admin/failed?tab=ingest"
          />
          <Kpi
            icon={<Webhook className="size-4" aria-hidden />}
            label={t("page.dashboard.kpi.webhookFailed")}
            value={webhookFailed}
            tone="danger"
            href="/admin/webhooks?tab=deliveries&status=failed"
          />
          <Kpi icon={<KeyRound className="size-4" aria-hidden />} label={t("page.dashboard.kpi.apiKeyAttention")} value={null} />
        </div>
      )}

      <Card className="mt-6">
        <div className="border-b border-border px-5 py-4">
          <h2 className="text-lg font-semibold">{t("page.dashboard.recent")}</h2>
        </div>
        <PendingApi message={t("common.notAvailable")} />
      </Card>
    </>
  );
}

function Kpi({
  icon,
  label,
  value,
  tone = "neutral",
  hint,
  href,
}: {
  icon: ReactNode;
  label: string;
  value: number | null;
  tone?: "neutral" | "warning" | "danger";
  hint?: string;
  href?: string;
}) {
  const { t } = useTranslation();
  const display = value === null ? t("common.dash") : value >= 100 ? "99+" : String(value);
  const hasAlert = value !== null && value > 0 && tone !== "neutral";
  const body = (
    <Card className={cx("p-5 transition-colors", href && "hover:bg-surface-2")}>
      <div className="flex items-center justify-between gap-2 text-sm font-medium text-muted">
        <span className="flex items-center gap-2">
          {icon}
          {label}
        </span>
        {hint && <span className="text-xs">{hint}</span>}
      </div>
      <p className="mt-2 text-[28px] leading-9 font-bold tabular-nums">
        <span className={cx(hasAlert && tone === "warning" && "text-warning", hasAlert && tone === "danger" && "text-danger")}>{display}</span>
      </p>
      {value === null && <p className="text-xs text-muted">{t("common.notAvailable")}</p>}
    </Card>
  );
  return href ? <Link to={href} className="block rounded-lg">{body}</Link> : body;
}
