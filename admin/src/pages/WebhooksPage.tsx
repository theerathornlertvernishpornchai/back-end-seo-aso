import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { PageHeader } from "../components/admin/PageHeader";
import { DeliveriesTable } from "../components/admin/DeliveriesTable";
import { NeedApiKey, PendingApi } from "../components/admin/states";
import { UrlFilter, UrlTabs } from "../components/admin/UrlControls";
import { Card } from "../components/ui";
import { useHasApiKey } from "../lib/queries";
import type { DeliveryStatus } from "../lib/types";

const DELIVERY_STATUSES: DeliveryStatus[] = ["pending", "delivered", "failed"];

export function WebhooksPage() {
  const { t } = useTranslation();
  const hasKey = useHasApiKey();
  const [params] = useSearchParams();
  const tab = params.get("tab") === "subscriptions" ? "subscriptions" : "deliveries";
  const statusParam = params.get("status");
  const status = DELIVERY_STATUSES.find((s) => s === statusParam);

  return (
    <>
      <PageHeader title={t("page.webhooks.title")} description={t("page.webhooks.description")} />
      <Card>
        <UrlTabs
          tabs={[
            { key: "deliveries", label: t("page.webhooks.tabs.deliveries") },
            { key: "subscriptions", label: t("page.webhooks.tabs.subscriptions") },
          ]}
          fallback="deliveries"
        />
        {!hasKey ? (
          <NeedApiKey />
        ) : tab === "subscriptions" ? (
          <PendingApi message={t("page.webhooks.subscriptionsPending")} />
        ) : (
          <>
            <div className="border-b border-border px-5 py-3">
              <UrlFilter
                options={DELIVERY_STATUSES.map((s) => ({ value: s, label: t(`status.delivery.${s}`) }))}
                label={t("page.webhooks.columns.status")}
              />
            </div>
            <DeliveriesTable status={status} emptyText={t("page.webhooks.empty")} />
          </>
        )}
      </Card>
    </>
  );
}
