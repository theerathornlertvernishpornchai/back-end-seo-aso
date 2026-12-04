import { useTranslation } from "react-i18next";
import { PageHeader } from "../components/admin/PageHeader";
import { ThaiTime } from "../components/admin/status";
import { EmptyState, NeedApiKey } from "../components/admin/states";
import { Badge, Card, Skeleton, cx } from "../components/ui";
import { formatBytes } from "../lib/format";
import { useAdminHealth, useHasAccess, useHealth } from "../lib/queries";

/**
 * สุขภาพระบบ (สเปก §6.4) — ถ้ามี API key จะแสดงตัวชี้วัดจาก GET /v1/admin/health (backend คิด status เอง)
 * ถ้าไม่มี key จะแสดงเฉพาะผล GET /health สาธารณะ
 */
export function HealthPage() {
  const { t } = useTranslation();
  const hasKey = useHasAccess();
  const publicHealth = useHealth();
  const admin = useAdminHealth();

  const apiState: Tone = publicHealth.isPending
    ? "unknown"
    : publicHealth.data
      ? publicHealth.data.status === "ok"
        ? "ok"
        : "down"
      : "unknown";
  const dbState = publicHealth.data?.db ?? "unknown";

  return (
    <>
      <PageHeader title={t("page.health.title")} description={t("page.health.description")} />

      {!hasKey ? (
        <Card className="mb-6">
          <NeedApiKey />
        </Card>
      ) : null}

      {hasKey && (
        <Card className="mb-6 p-5">
          {admin.isPending ? (
            <Skeleton className="h-16 w-full" />
          ) : admin.isError ? (
            <p className="text-sm text-danger" role="alert">
              {t("page.health.adminError")}
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-medium text-muted">{t("page.health.overall")}</span>
              <Badge tone={admin.data.status === "ok" ? "success" : admin.data.status === "degraded" ? "warning" : "danger"}>
                {t(`page.health.status.${admin.data.status}`)}
              </Badge>
              <span className="text-xs text-muted">
                {t("page.health.thresholdsNote", {
                  pct: Math.round(admin.data.thresholds.webhook_success_min * 100),
                  hours: admin.data.thresholds.agent_silence_hours,
                  backlog: admin.data.thresholds.retry_backlog_max,
                })}
              </span>
            </div>
          )}
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <StatCard label={t("page.health.api")} value={labelFor(apiState, t)} tone={apiState} />
        <StatCard
          label={t("page.health.db")}
          value={dbState === "ok" ? t("topbar.health.ok") : dbState === "unknown" ? t("topbar.health.unknown") : t("topbar.health.down")}
          tone={dbState === "ok" ? "ok" : dbState === "unknown" ? "unknown" : "down"}
        />
      </div>

      {hasKey && !admin.isPending && admin.data && (
        <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Metric
            label={t("page.health.webhookRate")}
            value={
              admin.data.checks.webhook_success_rate_24h === null
                ? t("page.health.notEnoughSample", { count: admin.data.checks.webhook_sample_24h, min: admin.data.thresholds.webhook_min_sample })
                : `${Math.round(admin.data.checks.webhook_success_rate_24h * 100)}%`
            }
            hint={t("page.health.last24h")}
          />
          <Metric label={t("page.health.retryBacklog")} value={String(admin.data.checks.retry_backlog)} hint={t("page.health.retryHint")} />
          <Metric label={t("page.health.imageStorage")} value={formatBytes(admin.data.checks.image_storage_bytes)} />
        </div>
      )}

      {hasKey && !admin.isPending && admin.data && (
        <Card className="mt-6">
          <div className="border-b border-border px-5 py-4">
            <h2 className="text-lg font-semibold">{t("page.health.agents")}</h2>
          </div>
          {admin.data.checks.agents.length === 0 ? (
            <EmptyState title={t("page.health.noAgents")} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-surface-2 text-left text-xs text-muted">
                  <tr>
                    <th className="px-5 py-2.5 font-medium">{t("page.sources.columns.code")}</th>
                    <th className="px-5 py-2.5 font-medium">{t("page.sources.columns.lastIngest")}</th>
                    <th className="px-5 py-2.5 font-medium">{t("page.sources.columns.state")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {admin.data.checks.agents.map((a) => (
                    <tr key={a.code}>
                      <td className="px-5 py-3 font-mono text-xs">{a.code}</td>
                      <td className="px-5 py-3">
                        {a.last_ingest_at ? <ThaiTime iso={a.last_ingest_at} mode="relative" /> : t("page.sources.neverIngested")}
                      </td>
                      <td className="px-5 py-3">
                        <Badge tone={a.stale ? "warning" : "success"}>{a.stale ? t("page.sources.stale") : t("page.sources.active")}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      <Card className="mt-6 p-5 text-sm">
        <p className="text-muted">
          {t("page.health.checkedAt")}:{" "}
          {publicHealth.dataUpdatedAt ? <ThaiTime iso={new Date(publicHealth.dataUpdatedAt).toISOString()} /> : t("common.dash")}
        </p>
      </Card>
    </>
  );
}

type Tone = "ok" | "down" | "unknown";

function labelFor(state: Tone, t: (k: string) => string) {
  return state === "ok" ? t("topbar.health.ok") : state === "down" ? t("topbar.health.down") : t("topbar.health.unknown");
}

function StatCard({ label, value, tone }: { label: string; value: string; tone: Tone }) {
  return (
    <Card className="p-5">
      <p className="text-sm font-medium text-muted">{label}</p>
      <p className="mt-2 flex items-center gap-2 text-xl font-semibold">
        <span
          aria-hidden
          className={cx("size-2.5 rounded-full", tone === "ok" && "bg-success", tone === "down" && "bg-danger", tone === "unknown" && "bg-muted")}
        />
        {value}
      </p>
    </Card>
  );
}

function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card className="p-5">
      <p className="text-sm font-medium text-muted">{label}</p>
      <p className="mt-2 text-2xl font-bold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </Card>
  );
}