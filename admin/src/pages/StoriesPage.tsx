import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { PageHeader } from "../components/admin/PageHeader";
import { EmptyState, ErrorState, NeedApiKey } from "../components/admin/states";
import { StoryStatusBadge, ThaiTime } from "../components/admin/status";
import { UrlFilter } from "../components/admin/UrlControls";
import { Card, Skeleton } from "../components/ui";
import { useHasAccess, useStories } from "../lib/queries";
import type { StoryStatus } from "../lib/types";

const STATUSES: StoryStatus[] = ["draft", "approved", "published", "rejected"];

/** Stories — ทั้งหมด: กรองสถานะจาก URL (สเปก §6.2) */
export function StoriesPage() {
  const { t } = useTranslation();
  const hasKey = useHasAccess();
  const [params] = useSearchParams();
  const status = STATUSES.find((s) => s === params.get("status"));
  const query = useStories(status, 50);

  return (
    <>
      <PageHeader title={t("page.stories.title")} description={t("page.stories.description")} />
      <Card>
        <div className="border-b border-border px-5 py-3">
          <UrlFilter
            options={STATUSES.map((s) => ({ value: s, label: t(`status.story.${s}`) }))}
            label={t("page.stories.filter.status")}
          />
        </div>
        {!hasKey ? (
          <NeedApiKey />
        ) : query.isPending ? (
          <div className="flex flex-col gap-2 p-5">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : query.isError ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : query.data.length === 0 ? (
          <EmptyState title={status ? t("page.stories.emptyFiltered") : t("page.stories.empty")} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-2 text-left text-xs text-muted">
                <tr>
                  <th className="px-5 py-2.5 font-medium">{t("page.stories.columns.id")}</th>
                  <th className="px-5 py-2.5 font-medium">{t("page.stories.columns.title")}</th>
                  <th className="px-5 py-2.5 font-medium">{t("page.stories.columns.category")}</th>
                  <th className="px-5 py-2.5 font-medium">{t("page.stories.columns.status")}</th>
                  <th className="px-5 py-2.5 font-medium">{t("page.stories.columns.updated")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {query.data.map((s) => (
                  <tr key={s.id} className="hover:bg-surface-2">
                    <td className="px-5 py-3 font-mono text-xs">#{s.id}</td>
                    <td className="max-w-md px-5 py-3">
                      {s.status === "draft" ? (
                        <Link to={`/admin/stories/review?id=${s.id}`} className="line-clamp-1 font-medium text-primary hover:underline">
                          {s.title}
                        </Link>
                      ) : (
                        <span className="line-clamp-1 font-medium">{s.title}</span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-muted">{s.category ?? t("common.dash")}</td>
                    <td className="px-5 py-3">
                      <StoryStatusBadge status={s.status} />
                    </td>
                    <td className="px-5 py-3">
                      <ThaiTime iso={s.updated_at} mode="relative" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="border-t border-border px-5 py-2 text-xs text-muted">{t("common.showingCount", { count: query.data.length })}</p>
          </div>
        )}
      </Card>
    </>
  );
}
