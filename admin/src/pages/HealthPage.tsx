import { useTranslation } from "react-i18next";
import { PageHeader } from "../components/admin/PageHeader";
import { ThaiTime } from "../components/admin/status";
import { Card, cx } from "../components/ui";
import { useHealth } from "../lib/queries";

/** สุขภาพระบบ (สเปก §6.4 หน้าอ่านอย่างเดียว) — ใช้ GET /health ที่มีอยู่ */
export function HealthPage() {
  const { t } = useTranslation();
  const health = useHealth();

  const apiState = health.isPending ? "unknown" : health.data ? (health.data.status === "ok" ? "ok" : "down") : "unknown";
  const dbState = health.data?.db ?? "unknown";

  return (
    <>
      <PageHeader title={t("page.health.title")} description={t("page.health.description")} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <StatCard label={t("page.health.api")} value={labelFor(apiState, t)} tone={apiState} />
        <StatCard label={t("page.health.db")} value={dbState === "ok" ? t("topbar.health.ok") : dbState === "unknown" ? t("topbar.health.unknown") : dbState} tone={dbState === "ok" ? "ok" : dbState === "unknown" ? "unknown" : "down"} />
      </div>
      <Card className="mt-6 p-5 text-sm">
        <p className="text-muted">
          {t("page.health.checkedAt")}:{" "}
          {health.dataUpdatedAt ? <ThaiTime iso={new Date(health.dataUpdatedAt).toISOString()} /> : t("common.dash")}
        </p>
        <p className="mt-2 text-muted">{t("page.health.pendingMetrics")}</p>
      </Card>
    </>
  );
}

function labelFor(state: "ok" | "down" | "unknown", t: (k: string) => string) {
  return state === "ok" ? t("topbar.health.ok") : state === "down" ? t("topbar.health.down") : t("topbar.health.unknown");
}

function StatCard({ label, value, tone }: { label: string; value: string; tone: "ok" | "down" | "unknown" }) {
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
