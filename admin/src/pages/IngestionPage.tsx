import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { PageHeader } from "../components/admin/PageHeader";
import { LoadMore } from "../components/admin/LoadMore";
import { EmptyState, ErrorState, NeedApiKey } from "../components/admin/states";
import { ThaiTime } from "../components/admin/status";
import { UrlFilter } from "../components/admin/UrlControls";
import { Badge, Card, Skeleton } from "../components/ui";
import { useAuditLogs, useHasAccess, type AuditFilters } from "../lib/queries";
import { detailText } from "../lib/format";

const OUTCOMES = ["create", "merge"] as const;
type Outcome = (typeof OUTCOMES)[number];

const ACTION_BY_OUTCOME: Record<Outcome, string> = {
  create: "ingest.create_story",
  merge: "ingest.merge_into_story",
};

/**
 * Ingestion log (สเปก §6.2): ประวัติการรับข่าวจาก audit log (action ขึ้นต้นด้วย ingest.)
 * ไม่มีรายการ "ล้มเหลว" เพราะ ingest ที่ถูกปฏิเสธไม่ได้ถูกบันทึกไว้
 */
export function IngestionPage() {
  const { t } = useTranslation();
  const hasKey = useHasAccess();
  const [params] = useSearchParams();
  const outcomeParam = params.get("outcome");
  const outcome = OUTCOMES.find((o) => o === outcomeParam);

  const filters: AuditFilters = outcome ? { action: ACTION_BY_OUTCOME[outcome] } : { action_prefix: "ingest." };
  const logs = useAuditLogs(filters);
  const rows = logs.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <>
      <PageHeader title={t("page.ingestion.title")} description={t("page.ingestion.description")} />
      {!hasKey ? (
        <Card>
          <NeedApiKey />
        </Card>
      ) : (
        <Card>
          <div className="border-b border-border px-5 py-3">
            <UrlFilter
              param="outcome"
              options={OUTCOMES.map((o) => ({ value: o, label: t(`page.ingestion.outcome.${o}`) }))}
              label={t("page.ingestion.filterLabel")}
            />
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
            <EmptyState title={t("page.ingestion.empty")} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-surface-2 text-left text-xs text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">{t("page.ingestion.columns.time")}</th>
                    <th className="px-4 py-2.5 font-medium">{t("page.ingestion.columns.outcome")}</th>
                    <th className="px-4 py-2.5 font-medium">{t("page.ingestion.columns.agent")}</th>
                    <th className="px-4 py-2.5 font-medium">{t("page.ingestion.columns.rawItem")}</th>
                    <th className="px-4 py-2.5 font-medium">{t("page.ingestion.columns.story")}</th>
                    <th className="px-4 py-2.5 font-medium">{t("page.ingestion.columns.match")}</th>
                    <th className="px-4 py-2.5 font-medium">{t("page.ingestion.columns.images")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((r) => {
                    const storyId = r.detail?.story_id;
                    const isMerge = r.action === ACTION_BY_OUTCOME.merge;
                    return (
                      <tr key={r.id} className="hover:bg-surface-2">
                        <td className="px-4 py-3">
                          <ThaiTime iso={r.created_at} />
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={isMerge ? "warning" : "success"}>{t(`page.ingestion.outcome.${isMerge ? "merge" : "create"}`)}</Badge>
                        </td>
                        <td className="px-4 py-3 text-xs">{r.actor_name ?? t("common.dash")}</td>
                        <td className="px-4 py-3 font-mono text-xs">#{r.entity_id}</td>
                        <td className="px-4 py-3">
                          {typeof storyId === "number" ? (
                            <Link to={`/admin/stories/review?id=${storyId}`} className="font-mono text-xs text-primary hover:underline">
                              #{storyId}
                            </Link>
                          ) : (
                            t("common.dash")
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-muted">{detailText(r.detail?.match_reason) ?? t("common.dash")}</td>
                        <td className="px-4 py-3 tabular-nums">{detailText(r.detail?.images_stored) ?? t("common.dash")}</td>
                      </tr>
                    );
                  })}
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
