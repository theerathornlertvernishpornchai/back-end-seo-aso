import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { ConfirmDialog } from "../components/admin/ConfirmDialog";
import { PageHeader } from "../components/admin/PageHeader";
import { EmptyState, ErrorState, NeedApiKey } from "../components/admin/states";
import { StoryStatusBadge, ThaiTime } from "../components/admin/status";
import { useToast } from "../components/admin/toast";
import { UrlFilter } from "../components/admin/UrlControls";
import { Button, Card, Skeleton } from "../components/ui";
import { ApiError } from "../lib/api";
import { can } from "../lib/admin/permissions";
import { useCurrentRole } from "../lib/admin/role";
import { useHasAccess, useStories, useUnpublishStory } from "../lib/queries";
import type { StoryDto, StoryStatus } from "../lib/types";

const STATUSES: StoryStatus[] = ["draft", "approved", "published", "rejected"];

function errText(e: unknown): string {
  return e instanceof ApiError ? e.message : e instanceof Error ? e.message : String(e);
}

/** Stories — ทั้งหมด: กรองสถานะจาก URL (สเปก §6.2) */
export function StoriesPage() {
  const { t } = useTranslation();
  const toast = useToast();
  const hasKey = useHasAccess();
  const role = useCurrentRole();
  const [params] = useSearchParams();
  const status = STATUSES.find((s) => s === params.get("status"));
  const query = useStories(status, 50);
  const unpublish = useUnpublishStory();
  const [pending, setPending] = useState<StoryDto | null>(null);

  const canUnpublish = can(role, "story.unpublish");

  const confirmUnpublish = () => {
    if (!pending) return;
    unpublish.mutate(pending.id, {
      onSuccess: () => {
        toast.success(t("page.stories.unpublish.done", { id: pending.id }));
        setPending(null);
      },
      onError: (e) => toast.error(errText(e)),
    });
  };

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
                  <th className="px-5 py-2.5 font-medium">{t("page.stories.columns.actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {query.data.map((s) => (
                  <tr key={s.id} className="hover:bg-surface-2">
                    <td className="px-5 py-3 font-mono text-xs">#{s.id}</td>
                    <td className="max-w-md px-5 py-3">
                      {s.status === "draft" || s.status === "approved" ? (
                        <Link
                          to={`/admin/stories/review?queue=${s.status}&id=${s.id}`}
                          className="line-clamp-1 font-medium text-primary hover:underline"
                        >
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
                    <td className="px-5 py-3">
                      {s.status === "published" && canUnpublish ? (
                        <Button
                          variant="secondary"
                          className="h-8 px-3 text-xs"
                          disabled={unpublish.isPending}
                          onClick={() => setPending(s)}
                        >
                          {t("page.stories.unpublish.button")}
                        </Button>
                      ) : (
                        <span className="text-xs text-muted">{t("common.dash")}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="border-t border-border px-5 py-2 text-xs text-muted">
              {t("common.showingCount", { count: query.data.length })}
            </p>
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={pending !== null}
        title={t("page.stories.unpublish.title")}
        body={
          pending
            ? t("page.stories.unpublish.body", { id: pending.id, title: pending.title })
            : null
        }
        confirmLabel={t("page.stories.unpublish.button")}
        loading={unpublish.isPending}
        onConfirm={confirmUnpublish}
        onCancel={() => setPending(null)}
      />
    </>
  );
}
