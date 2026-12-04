import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { PageHeader } from "../components/admin/PageHeader";
import { DeliveriesTable } from "../components/admin/DeliveriesTable";
import { RevealDialog } from "../components/admin/RevealDialog";
import { EmptyState, ErrorState, NeedApiKey } from "../components/admin/states";
import { UrlFilter, UrlTabs } from "../components/admin/UrlControls";
import { useToast } from "../components/admin/toast";
import { Badge, Button, Card, Dialog, Field, Input, Select, Skeleton } from "../components/ui";
import { ApiError } from "../lib/api";
import { can } from "../lib/admin/permissions";
import { useCurrentRole } from "../lib/admin/role";
import { useCategories, useConsumers, useCreateSubscription, useHasAccess, useSubscriptions } from "../lib/queries";
import type { CreatedSubscriptionDto, DeliveryStatus } from "../lib/types";
import { ThaiTime } from "../components/admin/status";

const DELIVERY_STATUSES: DeliveryStatus[] = ["pending", "delivered", "failed"];

export function WebhooksPage() {
  const { t } = useTranslation();
  const hasKey = useHasAccess();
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
          <SubscriptionsTab />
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

function SubscriptionsTab() {
  const { t } = useTranslation();
  const role = useCurrentRole();
  const subs = useSubscriptions();
  const [creating, setCreating] = useState(false);
  const [revealed, setRevealed] = useState<CreatedSubscriptionDto | null>(null);
  const canCreate = can(role, "subscription.create");

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
        <p className="text-sm text-muted">{t("page.webhooks.subscriptionsNote")}</p>
        <Button variant="primary" onClick={() => setCreating(true)} disabled={!canCreate}>
          <Plus className="size-4" aria-hidden />
          {t("page.webhooks.createSubscription")}
        </Button>
      </div>

      {subs.isPending ? (
        <div className="flex flex-col gap-2 p-5">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : subs.isError ? (
        <ErrorState error={subs.error} onRetry={() => void subs.refetch()} />
      ) : subs.data.length === 0 ? (
        <EmptyState title={t("page.webhooks.subscriptionsEmpty")} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-2 text-left text-xs text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">{t("page.webhooks.subColumns.id")}</th>
                <th className="px-4 py-2.5 font-medium">{t("page.webhooks.subColumns.consumer")}</th>
                <th className="px-4 py-2.5 font-medium">{t("page.webhooks.subColumns.category")}</th>
                <th className="px-4 py-2.5 font-medium">{t("page.webhooks.subColumns.url")}</th>
                <th className="px-4 py-2.5 font-medium">{t("page.webhooks.subColumns.failed")}</th>
                <th className="px-4 py-2.5 font-medium">{t("page.webhooks.subColumns.created")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {subs.data.map((s) => (
                <tr key={s.id} className="hover:bg-surface-2">
                  <td className="px-4 py-3 font-mono text-xs">#{s.id}</td>
                  <td className="px-4 py-3">
                    {s.consumer_name} <span className="font-mono text-xs text-muted">#{s.consumer_id}</span>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">{s.category}</td>
                  <td className="max-w-xs truncate px-4 py-3 font-mono text-xs" title={s.url}>
                    {s.url}
                  </td>
                  <td className="px-4 py-3">
                    {s.failed_deliveries > 0 ? (
                      <Badge tone="danger">{s.failed_deliveries}</Badge>
                    ) : (
                      <span className="text-muted">0</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <ThaiTime iso={s.created_at} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-border px-4 py-2 text-xs text-muted">{t("common.count", { count: subs.data.length })}</p>
        </div>
      )}

      {creating && (
        <CreateSubscriptionDialog
          onClose={() => setCreating(false)}
          onCreated={(res) => {
            setCreating(false);
            setRevealed(res);
          }}
        />
      )}
      {revealed && (
        <RevealDialog
          title={t("page.webhooks.secretTitle")}
          value={revealed.secret}
          warning={t("page.webhooks.secretWarning")}
          meta={`#${revealed.id} · ${revealed.url} · ${revealed.category}`}
          onClose={() => setRevealed(null)}
        />
      )}
    </>
  );
}

function CreateSubscriptionDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (res: CreatedSubscriptionDto) => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const consumers = useConsumers();
  const categories = useCategories();
  const create = useCreateSubscription();
  const [consumerId, setConsumerId] = useState("");
  const [categoryCode, setCategoryCode] = useState("");
  const [url, setUrl] = useState("");
  const [touched, setTouched] = useState(false);

  const urlOk = /^https:\/\/\S+$/.test(url.trim());
  const valid = Number(consumerId) > 0 && categoryCode.length > 0 && urlOk;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!valid) return;
    create.mutate(
      { consumer_id: Number(consumerId), category_code: categoryCode, url: url.trim() },
      {
        onSuccess: (res) => onCreated(res),
        onError: (err) => toast.error(err instanceof ApiError ? err.message : t("common.unknownError")),
      },
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t("page.webhooks.createSubscription")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" type="submit" form="create-subscription" loading={create.isPending}>
            {t("action.create")}
          </Button>
        </>
      }
    >
      <form id="create-subscription" onSubmit={submit} className="flex flex-col gap-4">
        <Field label={t("page.webhooks.fields.consumer")} htmlFor="sub-consumer">
          <Select id="sub-consumer" value={consumerId} onChange={(e) => setConsumerId(e.target.value)} disabled={consumers.isPending}>
            <option value="">{t("page.webhooks.pickConsumer")}</option>
            {(consumers.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} (#{c.id})
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("page.webhooks.fields.category")} htmlFor="sub-category">
          <Select id="sub-category" value={categoryCode} onChange={(e) => setCategoryCode(e.target.value)} disabled={categories.isPending}>
            <option value="">{t("page.webhooks.pickCategory")}</option>
            {(categories.data ?? []).map((c) => (
              <option key={c.id} value={c.code}>
                {c.name} ({c.code})
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label={t("page.webhooks.fields.url")}
          htmlFor="sub-url"
          hint={t("page.webhooks.urlHint")}
          error={touched && !urlOk ? t("page.webhooks.errors.url") : undefined}
        >
          <Input id="sub-url" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" autoComplete="off" />
        </Field>
      </form>
    </Dialog>
  );
}
