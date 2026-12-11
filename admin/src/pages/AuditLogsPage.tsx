import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { PageHeader } from "../components/admin/PageHeader";
import { LoadMore } from "../components/admin/LoadMore";
import { EmptyState, ErrorState, NeedApiKey } from "../components/admin/states";
import { ThaiTime } from "../components/admin/status";
import { Button, Card, Input, Select, Skeleton } from "../components/ui";
import { useAuditLogs, useHasAccess } from "../lib/queries";

const ENTITY_TYPES = [
  "story",
  "raw_item",
  "category",
  "agent",
  "consumer",
  "api_key",
  "webhook_subscription",
  "webhook_delivery",
] as const;

/** Audit log (สเปก §6.2): บันทึกการกระทำที่เขียนลงฐานข้อมูล — กรองด้วยชนิดของ entity และ action (ตรงตัว) */
export function AuditLogsPage() {
  const { t } = useTranslation();
  const hasKey = useHasAccess();
  const [params, setParams] = useSearchParams();
  const entity = ENTITY_TYPES.find((e) => e === params.get("entity")) ?? "";
  const action = params.get("action") ?? "";

  const setParam = (key: string, value: string) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    });

  const logs = useAuditLogs({ entity_type: entity || undefined, action: action || undefined });
  const rows = logs.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <>
      <PageHeader title={t("page.auditLogs.title")} description={t("page.auditLogs.description")} />
      {!hasKey ? (
        <Card>
          <NeedApiKey />
        </Card>
      ) : (
        <Card>
          <div className="flex flex-wrap items-end gap-3 border-b border-border px-5 py-3">
            <Select
              aria-label={t("page.auditLogs.filters.entity")}
              className="h-9 w-auto min-w-44 text-sm"
              value={entity}
              onChange={(e) => setParam("entity", e.target.value)}
            >
              <option value="">{t("page.auditLogs.filters.allEntities")}</option>
              {ENTITY_TYPES.map((e) => (
                <option key={e} value={e}>
                  {e}
                </option>
              ))}
            </Select>
            <ActionFilter key={action} initial={action} onSubmit={(v) => setParam("action", v)} />
          </div>

          {logs.isPending ? (
            <div className="flex flex-col gap-2 p-5">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : logs.isError ? (
            <ErrorState error={logs.error} onRetry={() => void logs.refetch()} />
          ) : rows.length === 0 ? (
            <EmptyState title={t("page.auditLogs.empty")} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-surface-2 text-left text-xs text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">{t("page.auditLogs.columns.time")}</th>
                    <th className="px-4 py-2.5 font-medium">{t("page.auditLogs.columns.actor")}</th>
                    <th className="px-4 py-2.5 font-medium">{t("page.auditLogs.columns.action")}</th>
                    <th className="px-4 py-2.5 font-medium">{t("page.auditLogs.columns.entity")}</th>
                    <th className="px-4 py-2.5 font-medium">{t("page.auditLogs.columns.detail")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((r) => (
                    <tr key={r.id} className="align-top hover:bg-surface-2">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <ThaiTime iso={r.created_at} />
                      </td>
                      <td className="px-4 py-3 text-xs">{r.actor_name ?? t("page.auditLogs.system")}</td>
                      <td className="px-4 py-3 font-mono text-xs">{r.action}</td>
                      <td className="px-4 py-3 font-mono text-xs">
                        {r.entity_type} #{r.entity_id}
                      </td>
                      <td className="max-w-md px-4 py-3">
                        {r.detail ? (
                          <details>
                            <summary className="cursor-pointer text-xs text-primary">{t("page.auditLogs.showDetail")}</summary>
                            <pre className="mt-2 overflow-x-auto rounded-md bg-surface-2 p-2 font-mono text-xs whitespace-pre-wrap">
                              {JSON.stringify(r.detail, null, 2)}
                            </pre>
                          </details>
                        ) : (
                          <span className="text-muted">{t("common.dash")}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <LoadMore
                count={rows.length}
                hasNext={logs.hasNextPage ?? false}
                loading={logs.isFetchingNextPage}
                onLoad={() => void logs.fetchNextPage()}
              />
            </div>
          )}
        </Card>
      )}
    </>
  );
}

function ActionFilter({ initial, onSubmit }: { initial: string; onSubmit: (v: string) => void }) {
  const { t } = useTranslation();
  const [value, setValue] = useState(initial);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit(value.trim());
  };
  return (
    <form onSubmit={submit} className="flex items-center gap-2">
      <Input
        aria-label={t("page.auditLogs.filters.action")}
        placeholder={t("page.auditLogs.filters.actionPlaceholder")}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        className="h-9 w-56 font-mono text-sm"
      />
      <Button type="submit" variant="secondary" className="h-9 px-3 text-sm">
        {t("common.search")}
      </Button>
    </form>
  );
}
