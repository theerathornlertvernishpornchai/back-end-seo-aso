import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { AlertTriangle, FileText, Inbox, KeyRound, Webhook, Copy } from "lucide-react";
import { PageHeader } from "../components/admin/PageHeader";
import { NeedApiKey, EmptyState, ErrorState } from "../components/admin/states";
import { StoryStatusBadge, ThaiTime } from "../components/admin/status";
import { Card, Skeleton, cx } from "../components/ui";
import { useDashboard, useHasApiKey } from "../lib/queries";

const RANGES = ["today", "7d"] as const;
type Range = (typeof RANGES)[number];

/** Dashboard (สเปก §6.1): KPI จาก GET /v1/admin/dashboard — ค่า null = ยังไม่มีแหล่งข้อมูล (แสดง "—") */
export function DashboardPage() {
  const { t } = useTranslation();
  const hasKey = useHasApiKey();
  const [params, setParams] = useSearchParams();
  const range: Range = params.get("range") === "7d" ? "7d" : "today";
  const dash = useDashboard(range);

  const setRange = (r: Range) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      next.set("range", r);
      return next;
    });

  const kpi = dash.data?.kpi;
  const rangeLabel = t(`page.dashboard.range.${range}`);

  return (
    <>
      <PageHeader
        title={t("page.dashboard.title")}
        description={t("page.dashboard.description")}
        actions={
          <div role="group" aria-label={t("page.dashboard.rangeLabel")} className="inline-flex rounded-md border border-border bg-surface p-0.5">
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
      ) : dash.isError ? (
        <Card>
          <ErrorState error={dash.error} onRetry={() => void dash.refetch()} />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <Kpi
              icon={<FileText className="size-4" aria-hidden />}
              label={t("page.dashboard.kpi.draftStories")}
              value={kpi?.draft_stories ?? null}
              tone="warning"
              href="/admin/stories/review"
              pending={dash.isPending}
            />
            <Kpi
              icon={<Inbox className="size-4" aria-hidden />}
              label={`${t("page.dashboard.kpi.rawItems")} · ${rangeLabel}`}
              value={kpi?.raw_items ?? null}
              href={`/admin/raw-items`}
              pending={dash.isPending}
            />
            <Kpi
              icon={<Copy className="size-4" aria-hidden />}
              label={`${t("page.dashboard.kpi.duplicates")} · ${rangeLabel}`}
              value={kpi?.duplicates_merged ?? null}
              href={`/admin/ingestion?outcome=merge`}
              pending={dash.isPending}
            />
            <Kpi
              icon={<AlertTriangle className="size-4" aria-hidden />}
              label={t("page.dashboard.kpi.ingestFailed")}
              value={kpi?.ingest_failed_24h ?? null}
              hint={t("page.dashboard.kpi.ingestFailedHint")}
              pending={dash.isPending}
            />
            <Kpi
              icon={<Webhook className="size-4" aria-hidden />}
              label={t("page.dashboard.kpi.webhookFailed")}
              value={kpi?.webhook_failed ?? null}
              tone="danger"
              href="/admin/webhooks?tab=deliveries&status=failed"
              pending={dash.isPending}
            />
            <Kpi
              icon={<KeyRound className="size-4" aria-hidden />}
              label={t("page.dashboard.kpi.apiKeyAttention")}
              value={kpi?.api_keys_attention ?? null}
              tone="warning"
              hint={t("page.dashboard.kpi.apiKeyAttentionHint")}
              href="/admin/api-keys?status=active"
              pending={dash.isPending}
            />
          </div>

          <Card className="mt-6">
            <div className="border-b border-border px-5 py-4">
              <h2 className="text-lg font-semibold">{t("page.dashboard.recent")}</h2>
            </div>
            {dash.isPending ? (
              <div className="flex flex-col gap-2 p-5">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-10 w-full" />
                ))}
              </div>
            ) : dash.data && dash.data.recent_stories.length > 0 ? (
              <ul className="divide-y divide-border">
                {dash.data.recent_stories.map((s) => (
                  <li key={s.id}>
                    <Link
                      to={`/admin/stories/review?id=${s.id}`}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 hover:bg-surface-2"
                    >
                      <span className="min-w-0 truncate text-sm font-medium">{s.title}</span>
                      <span className="flex items-center gap-3">
                        <StoryStatusBadge status={s.status} />
                        <span className="text-xs text-muted">
                          <ThaiTime iso={s.at} mode="relative" />
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title={t("page.dashboard.noRecent")} />
            )}
          </Card>
        </>
      )}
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
  pending,
}: {
  icon: ReactNode;
  label: string;
  value: number | null;
  tone?: "neutral" | "warning" | "danger";
  hint?: string;
  href?: string;
  pending?: boolean;
}) {
  const { t } = useTranslation();
  const display = pending || value === null ? t("common.dash") : value >= 100 ? "99+" : String(value);
  const hasAlert = value !== null && value > 0 && tone !== "neutral";
  const body = (
    <Card className={cx("p-5 transition-colors", href && "hover:bg-surface-2")}>
      <div className="flex items-center justify-between gap-2 text-sm font-medium text-muted">
        <span className="flex items-center gap-2">
          {icon}
          {label}
        </span>
      </div>
      <p className="mt-2 text-[28px] leading-9 font-bold tabular-nums">
        <span className={cx(hasAlert && tone === "warning" && "text-warning", hasAlert && tone === "danger" && "text-danger")}>{display}</span>
      </p>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </Card>
  );
  return href ? (
    <Link to={href} className="block rounded-lg">
      {body}
    </Link>
  ) : (
    body
  );
}
