import { useTranslation } from "react-i18next";
import { RotateCw } from "lucide-react";
import { useDeliveries, useRetryDelivery } from "../../lib/queries";
import { can } from "../../lib/admin/permissions";
import { useCurrentRole } from "../../lib/admin/role";
import type { DeliveryStatus } from "../../lib/types";
import { Button, Skeleton } from "../ui";
import { DeliveryStatusBadge, ThaiTime } from "./status";
import { EmptyState, ErrorState } from "./states";
import { useToast } from "./toast";

/** ตาราง Delivery log ใช้ร่วมระหว่าง Webhooks และ Failed & Retry (สเปก §3 / §6.2) */
export function DeliveriesTable({ status, emptyText }: { status?: DeliveryStatus; emptyText: string }) {
  const { t } = useTranslation();
  const role = useCurrentRole();
  const toast = useToast();
  const query = useDeliveries(status, 50);
  const retry = useRetryDelivery();

  if (query.isPending) {
    return (
      <div className="flex flex-col gap-2 p-5">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
    );
  }
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const rows = query.data ?? [];
  if (rows.length === 0) return <EmptyState title={emptyText} />;

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-surface-2 text-left text-xs text-muted">
          <tr>
            <th className="px-4 py-2.5 font-medium">{t("page.webhooks.columns.id")}</th>
            <th className="px-4 py-2.5 font-medium">{t("page.webhooks.columns.story")}</th>
            <th className="px-4 py-2.5 font-medium">{t("page.webhooks.columns.subscription")}</th>
            <th className="px-4 py-2.5 font-medium">{t("page.webhooks.columns.status")}</th>
            <th className="px-4 py-2.5 font-medium">{t("page.webhooks.columns.attempts")}</th>
            <th className="px-4 py-2.5 font-medium">{t("page.webhooks.columns.lastError")}</th>
            <th className="px-4 py-2.5 font-medium">{t("page.webhooks.columns.nextAttempt")}</th>
            <th className="px-4 py-2.5 font-medium">
              <span className="sr-only">{t("common.copy")}</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((d) => {
            const canRetry = d.status === "failed" && can(role, "failed.retry");
            return (
              <tr key={d.id} className="hover:bg-surface-2">
                <td className="px-4 py-3 font-mono text-xs">#{d.id}</td>
                <td className="px-4 py-3 font-mono text-xs">#{d.story_id}</td>
                <td className="px-4 py-3 font-mono text-xs">#{d.subscription_id}</td>
                <td className="px-4 py-3">
                  <DeliveryStatusBadge status={d.status} />
                </td>
                <td className="px-4 py-3 tabular-nums">{d.attempts}</td>
                <td className="max-w-xs truncate px-4 py-3 text-muted" title={d.last_error ?? undefined}>
                  {d.last_error ?? t("common.dash")}
                </td>
                <td className="px-4 py-3">{d.status === "pending" ? <ThaiTime iso={d.next_attempt_at} mode="relative" /> : t("common.dash")}</td>
                <td className="px-4 py-3 text-right">
                  {canRetry && (
                    <Button
                      variant="secondary"
                      className="h-8 px-3 text-xs"
                      loading={retry.isPending && retry.variables === d.id}
                      onClick={() =>
                        retry.mutate(d.id, {
                          onSuccess: () => toast.success(t("page.webhooks.retried")),
                          onError: (e) => toast.error(e instanceof Error ? e.message : t("common.unknownError")),
                        })
                      }
                    >
                      <RotateCw className="size-3.5" aria-hidden />
                      {t("action.retry")}
                    </Button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="border-t border-border px-4 py-2 text-xs text-muted">{t("common.showingCount", { count: rows.length })}</p>
    </div>
  );
}