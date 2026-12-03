import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { ExternalLink } from "lucide-react";
import { PageHeader } from "../components/admin/PageHeader";
import { LoadMore } from "../components/admin/LoadMore";
import { EmptyState, ErrorState, NeedApiKey } from "../components/admin/states";
import { StoryStatusBadge, ThaiTime } from "../components/admin/status";
import { UrlFilter } from "../components/admin/UrlControls";
import { Button, Card, Dialog, Input, Select, Skeleton } from "../components/ui";
import { useAgents, useCategories, useHasApiKey, useRawItem, useRawItems, type RawItemFilters } from "../lib/queries";
import type { StoryStatus } from "../lib/types";

const STATUSES: StoryStatus[] = ["draft", "approved", "published", "rejected"];

/** Raw items (สเปก §6.2): ข่าวดิบทุกชิ้นที่บอทส่งเข้ามา — ตัวกรองอยู่ใน URL เพื่อแชร์ลิงก์ได้ */
export function RawItemsPage() {
  const { t } = useTranslation();
  const hasKey = useHasApiKey();
  const [params, setParams] = useSearchParams();
  const [selected, setSelected] = useState<number | null>(null);

  const statusParam = params.get("status");
  const filters: RawItemFilters = {
    agent_code: params.get("agent") || undefined,
    category: params.get("category") || undefined,
    q: params.get("q") || undefined,
    story_status: STATUSES.find((s) => s === statusParam),
  };

  const setParam = (key: string, value: string) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    });

  const agents = useAgents();
  const categories = useCategories();
  const items = useRawItems(filters);
  const rows = items.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <>
      <PageHeader title={t("page.rawItems.title")} description={t("page.rawItems.description")} />
      {!hasKey ? (
        <Card>
          <NeedApiKey />
        </Card>
      ) : (
        <Card>
          <div className="flex flex-col gap-3 border-b border-border px-5 py-3">
            <div className="flex flex-wrap items-center gap-3">
              <Select
                aria-label={t("page.rawItems.filters.agent")}
                className="h-9 w-auto min-w-44 text-sm"
                value={params.get("agent") ?? ""}
                onChange={(e) => setParam("agent", e.target.value)}
              >
                <option value="">{t("page.rawItems.filters.allAgents")}</option>
                {(agents.data ?? []).map((a) => (
                  <option key={a.id} value={a.code}>
                    {a.name} ({a.code})
                  </option>
                ))}
              </Select>
              <Select
                aria-label={t("page.rawItems.filters.category")}
                className="h-9 w-auto min-w-44 text-sm"
                value={params.get("category") ?? ""}
                onChange={(e) => setParam("category", e.target.value)}
              >
                <option value="">{t("page.rawItems.filters.allCategories")}</option>
                {(categories.data ?? []).map((c) => (
                  <option key={c.id} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </Select>
              <SearchBox key={params.get("q") ?? ""} initial={params.get("q") ?? ""} onSubmit={(v) => setParam("q", v)} />
            </div>
            <UrlFilter
              options={STATUSES.map((s) => ({ value: s, label: t(`status.story.${s}`) }))}
              label={t("page.rawItems.filters.status")}
            />
          </div>

          {items.isPending ? (
            <div className="flex flex-col gap-2 p-5">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : items.isError ? (
            <ErrorState error={items.error} onRetry={() => void items.refetch()} />
          ) : rows.length === 0 ? (
            <EmptyState title={t("page.rawItems.empty")} description={t("page.rawItems.emptyHint")} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-surface-2 text-left text-xs text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">{t("page.rawItems.columns.id")}</th>
                    <th className="px-4 py-2.5 font-medium">{t("page.rawItems.columns.title")}</th>
                    <th className="px-4 py-2.5 font-medium">{t("page.rawItems.columns.agent")}</th>
                    <th className="px-4 py-2.5 font-medium">{t("page.rawItems.columns.received")}</th>
                    <th className="px-4 py-2.5 font-medium">{t("page.rawItems.columns.story")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((r) => (
                    <tr key={r.id} className="hover:bg-surface-2">
                      <td className="px-4 py-3 font-mono text-xs">
                        <button type="button" className="text-primary hover:underline" onClick={() => setSelected(r.id)}>
                          #{r.id}
                        </button>
                      </td>
                      <td className="max-w-md px-4 py-3">
                        <button type="button" className="line-clamp-2 text-left font-medium hover:underline" onClick={() => setSelected(r.id)}>
                          {r.title}
                        </button>
                        <span className="mt-0.5 block text-xs text-muted">{r.source_name}</span>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs">{r.agent_code}</td>
                      <td className="px-4 py-3">
                        <ThaiTime iso={r.created_at} mode="relative" />
                      </td>
                      <td className="px-4 py-3">
                        {r.story_id !== null && r.story_status ? (
                          <Link to={`/admin/stories/review?id=${r.story_id}`} className="inline-flex items-center gap-2 hover:underline">
                            <StoryStatusBadge status={r.story_status} />
                            <span className="font-mono text-xs text-muted">#{r.story_id}</span>
                          </Link>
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
                hasNext={items.hasNextPage ?? false}
                loading={items.isFetchingNextPage}
                onLoad={() => void items.fetchNextPage()}
              />
            </div>
          )}
        </Card>
      )}

      {selected !== null && <RawItemDialog id={selected} onClose={() => setSelected(null)} />}
    </>
  );
}

function SearchBox({ initial, onSubmit }: { initial: string; onSubmit: (v: string) => void }) {
  const { t } = useTranslation();
  const [value, setValue] = useState(initial);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit(value.trim());
  };
  return (
    <form onSubmit={submit} className="flex items-center gap-2">
      <Input
        aria-label={t("page.rawItems.filters.search")}
        placeholder={t("page.rawItems.filters.searchPlaceholder")}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        className="h-9 w-64 text-sm"
      />
      <Button type="submit" variant="secondary" className="h-9 px-3 text-sm">
        {t("common.search")}
      </Button>
    </form>
  );
}

function RawItemDialog({ id, onClose }: { id: number; onClose: () => void }) {
  const { t } = useTranslation();
  const item = useRawItem(id);

  return (
    <Dialog open onClose={onClose} title={`${t("page.rawItems.detailTitle")} #${id}`} width="max-w-2xl">
      {item.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : item.isError ? (
        <ErrorState error={item.error} onRetry={() => void item.refetch()} />
      ) : (
        <div className="flex flex-col gap-4 text-sm">
          <div>
            <h3 className="text-base font-semibold">{item.data.title}</h3>
            <p className="mt-1 text-muted">
              {item.data.source_name} · <span className="font-mono text-xs">{item.data.agent_code}</span> ·{" "}
              {item.data.published_at ? <ThaiTime iso={item.data.published_at} /> : t("common.dash")}
            </p>
            <a href={item.data.source_url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-primary hover:underline">
              <ExternalLink className="size-3.5" aria-hidden />
              <span className="break-all">{item.data.source_url}</span>
            </a>
          </div>
          {item.data.summary && (
            <p className="rounded-md bg-surface-2 px-3 py-2">
              <span className="mb-1 block text-xs font-medium text-muted">{t("page.rawItems.detail.summary")}</span>
              {item.data.summary}
            </p>
          )}
          <div>
            <span className="mb-1 block text-xs font-medium text-muted">{t("page.rawItems.detail.body")}</span>
            <pre className="max-h-80 overflow-auto rounded-md border border-border p-3 font-sans leading-6 whitespace-pre-wrap">{item.data.body}</pre>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
            <dt className="text-muted">{t("page.rawItems.detail.images")}</dt>
            <dd className="tabular-nums">{item.data.image_urls.length}</dd>
            <dt className="text-muted">{t("page.rawItems.detail.tags")}</dt>
            <dd>{item.data.tags.length ? item.data.tags.join(", ") : t("common.dash")}</dd>
            <dt className="text-muted">{t("page.rawItems.detail.externalId")}</dt>
            <dd className="font-mono break-all">{item.data.external_id}</dd>
          </dl>
          {item.data.story_id !== null && (
            <Link to={`/admin/stories/review?id=${item.data.story_id}`} className="font-medium text-primary hover:underline" onClick={onClose}>
              {t("page.rawItems.detail.openStory", { id: item.data.story_id })}
            </Link>
          )}
        </div>
      )}
    </Dialog>
  );
}
