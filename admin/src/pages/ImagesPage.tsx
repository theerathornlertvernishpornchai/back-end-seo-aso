import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { PageHeader } from "../components/admin/PageHeader";
import { LoadMore } from "../components/admin/LoadMore";
import { ProtectedImage } from "../components/admin/ProtectedImage";
import { EmptyState, ErrorState, NeedApiKey } from "../components/admin/states";
import { StoryStatusBadge, ThaiTime } from "../components/admin/status";
import { Card, Skeleton } from "../components/ui";
import { formatBytes } from "../lib/format";
import { useHasAccess, useImages } from "../lib/queries";

/** รูปภาพ (สเปก §6.2): รูปที่ดาวน์โหลดและแปลงแล้ว — โหลดผ่าน API key (ProtectedImage) */
export function ImagesPage() {
  const { t } = useTranslation();
  const hasKey = useHasAccess();
  const images = useImages();
  const rows = images.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <>
      <PageHeader title={t("page.images.title")} description={t("page.images.description")} />
      {!hasKey ? (
        <Card>
          <NeedApiKey />
        </Card>
      ) : images.isPending ? (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4 xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-40 w-full" />
          ))}
        </div>
      ) : images.isError ? (
        <Card>
          <ErrorState error={images.error} onRetry={() => void images.refetch()} />
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState title={t("page.images.empty")} description={t("page.images.emptyHint")} />
        </Card>
      ) : (
        <Card>
          <ul className="grid grid-cols-2 gap-4 p-5 md:grid-cols-4 xl:grid-cols-6">
            {rows.map((img) => (
              <li key={img.id} className="flex min-w-0 flex-col gap-2">
                <div className="aspect-video overflow-hidden rounded-md border border-border bg-surface-2">
                  <ProtectedImage src={img.url} alt={img.story_title} className="size-full object-cover" />
                </div>
                <Link to={`/admin/stories/review?id=${img.story_id}`} className="line-clamp-2 text-sm font-medium hover:underline">
                  {img.story_title}
                </Link>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                  <StoryStatusBadge status={img.story_status} />
                  <span className="tabular-nums">
                    {img.width}×{img.height} · {formatBytes(img.bytes)}
                  </span>
                </div>
                <span className="text-xs text-muted">
                  <ThaiTime iso={img.created_at} mode="relative" />
                </span>
              </li>
            ))}
          </ul>
          <LoadMore
            count={rows.length}
            hasNext={images.hasNextPage ?? false}
            loading={images.isFetchingNextPage}
            onLoad={() => void images.fetchNextPage()}
          />
        </Card>
      )}
    </>
  );
}
