import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { PageHeader } from "../components/admin/PageHeader";
import { DeliveriesTable } from "../components/admin/DeliveriesTable";
import { NeedApiKey, PendingApi } from "../components/admin/states";
import { UrlTabs } from "../components/admin/UrlControls";
import { Card } from "../components/ui";
import { useHasAccess } from "../lib/queries";

/** Failed & Retry: แท็บ ingest/รูป ยังไม่มี API — แท็บ webhook ใช้ delivery ที่ล้มเหลวได้จริง */
export function FailedPage() {
  const { t } = useTranslation();
  const hasKey = useHasAccess();
  const [params] = useSearchParams();
  const tab = params.get("tab");
  const active = tab === "ingest" || tab === "images" ? tab : "webhook";

  return (
    <>
      <PageHeader title={t("page.failed.title")} description={t("page.failed.description")} />
      <Card>
        <UrlTabs
          tabs={[
            { key: "ingest", label: t("page.failed.tabs.ingest") },
            { key: "webhook", label: t("page.failed.tabs.webhook") },
            { key: "images", label: t("page.failed.tabs.images") },
          ]}
          fallback="webhook"
        />
        {active === "ingest" && <PendingApi message={t("page.failed.ingestPending")} />}
        {active === "images" && <PendingApi message={t("page.failed.imagesPending")} />}
        {active === "webhook" &&
          (hasKey ? <DeliveriesTable status="failed" emptyText={t("page.failed.empty")} /> : <NeedApiKey />)}
      </Card>
    </>
  );
}
