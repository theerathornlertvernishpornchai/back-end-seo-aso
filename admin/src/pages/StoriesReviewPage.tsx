import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { ExternalLink, Globe, ImageOff } from "lucide-react";
import { PageHeader } from "../components/admin/PageHeader";
import { ConfirmDialog } from "../components/admin/ConfirmDialog";
import { EmptyState, ErrorState, NeedApiKey } from "../components/admin/states";
import { StoryStatusBadge, ThaiTime } from "../components/admin/status";
import { useToast } from "../components/admin/toast";
import { ProtectedImage } from "../components/admin/ProtectedImage";
import { StoryDiff } from "../components/admin/DiffView";
import { Button, Card, Dialog, Field, Input, Select, Skeleton, Textarea, cx } from "../components/ui";
import { ApiError } from "../lib/api";
import { can } from "../lib/admin/permissions";
import { useCurrentRole } from "../lib/admin/role";
import {
  useCategories,
  useHasAccess,
  useStories,
  useStory,
  useStoryTransition,
  useUpdateStory,
  type StoryPatch,
} from "../lib/queries";
import type { StoryDetailDto, StoryDto } from "../lib/types";

type Queue = "draft" | "approved";
const AUTOSAVE_MS = 1500;

/**
 * คิวตรวจ (สเปก §6.3): 3 คอลัมน์ — คิว | ฟอร์ม | แหล่งที่มา
 * คีย์ลัด A อนุมัติ · R ปฏิเสธ · J/N ถัดไป · K ก่อนหน้า · บันทึกอัตโนมัติ 1.5 วิ
 */
export function StoriesReviewPage() {
  const { t } = useTranslation();
  const hasKey = useHasAccess();
  const [params, setParams] = useSearchParams();
  const queue: Queue = params.get("queue") === "approved" ? "approved" : "draft";
  const idParam = Number(params.get("id"));
  const list = useStories(queue, 100);
  const items: StoryDto[] = list.data ?? [];

  const selectedId: number | null =
    Number.isInteger(idParam) && idParam > 0 ? idParam : (items[0]?.id ?? null);
  const index = items.findIndex((s) => s.id === selectedId);

  const select = useCallback(
    (id: number | null) => {
      setParams((p) => {
        const next = new URLSearchParams(p);
        if (id === null) next.delete("id");
        else next.set("id", String(id));
        return next;
      });
    },
    [setParams],
  );

  const setQueue = (q: Queue) => {
    setParams((p) => {
      const next = new URLSearchParams(p);
      next.set("queue", q);
      next.delete("id");
      return next;
    });
  };

  if (!hasKey) {
    return (
      <>
        <PageHeader title={t("page.storiesReview.title")} description={t("page.storiesReview.description")} />
        <Card>
          <NeedApiKey />
        </Card>
      </>
    );
  }

  const nextAfter = (): number | null => items[index + 1]?.id ?? items[index - 1]?.id ?? null;

  return (
    <>
      <PageHeader title={t("page.storiesReview.title")} description={t("page.storiesReview.description")} />
      <div className="grid gap-4 xl:grid-cols-[300px_minmax(0,1fr)_280px]">
        <Card className="flex max-h-[calc(100vh-11rem)] flex-col xl:sticky xl:top-20">
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div role="group" aria-label={t("page.storiesReview.queue")} className="inline-flex rounded-md border border-border p-0.5">
              {(["draft", "approved"] as const).map((q) => (
                <button
                  key={q}
                  type="button"
                  aria-pressed={queue === q}
                  onClick={() => setQueue(q)}
                  className={cx("h-7 rounded px-2.5 text-xs font-medium", queue === q ? "bg-primary-soft text-primary" : "text-muted")}
                >
                  {t(`page.storiesReview.queueLabel.${q}`)}
                </button>
              ))}
            </div>
            <span className="text-xs text-muted tabular-nums">{list.data ? t("common.count", { count: items.length }) : ""}</span>
          </div>
          <QueueList
            items={items}
            pending={list.isPending}
            error={list.isError ? list.error : null}
            onRetry={() => void list.refetch()}
            selectedId={selectedId}
            onSelect={select}
            queue={queue}
          />
        </Card>

        {selectedId === null ? (
          <Card className="xl:col-span-2">
            <EmptyState
              title={t("page.storiesReview.empty")}
              description={t("page.storiesReview.selectPrompt")}
              action={
                <Link to="/admin/stories" className="text-sm font-medium text-primary hover:underline">
                  {t("page.storiesReview.emptyLink")}
                </Link>
              }
            />
          </Card>
        ) : (
          <StoryPane
            id={selectedId}
            onNext={() => {
              const n = items[index + 1];
              if (n) select(n.id);
            }}
            onPrev={() => {
              const p = items[index - 1];
              if (p) select(p.id);
            }}
            onAfterAction={() => select(nextAfter())}
          />
        )}
      </div>
    </>
  );
}

function QueueList({
  items,
  pending,
  error,
  onRetry,
  selectedId,
  onSelect,
  queue,
}: {
  items: StoryDto[];
  pending: boolean;
  error: unknown;
  onRetry: () => void;
  selectedId: number | null;
  onSelect: (id: number) => void;
  queue: Queue;
}) {
  const { t } = useTranslation();
  if (pending) {
    return (
      <div className="flex flex-col gap-2 p-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-16 w-full" />
        ))}
      </div>
    );
  }
  if (error) return <ErrorState error={error} onRetry={onRetry} />;
  if (items.length === 0) {
    return <EmptyState title={queue === "draft" ? t("page.storiesReview.empty") : t("page.storiesReview.emptyApproved")} />;
  }
  return (
    <ul className="flex-1 overflow-y-auto p-2" aria-label={t("page.storiesReview.queue")}>
      {items.map((s) => {
        const active = s.id === selectedId;
        return (
          <li key={s.id}>
            <button
              type="button"
              onClick={() => onSelect(s.id)}
              aria-current={active ? "true" : undefined}
              className={cx(
                "flex w-full flex-col gap-1 rounded-md px-3 py-2.5 text-left transition-colors",
                active ? "bg-primary-soft" : "hover:bg-surface-2",
              )}
            >
              <span className={cx("line-clamp-2 text-sm font-medium", active && "text-primary")}>{s.title}</span>
              <span className="flex items-center gap-2 text-xs text-muted">
                <span>{s.category ?? t("common.dash")}</span>
                <span aria-hidden>·</span>
                <ThaiTime iso={s.updated_at} mode="relative" />
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function StoryPane({
  id,
  onNext,
  onPrev,
  onAfterAction,
}: {
  id: number;
  onNext: () => void;
  onPrev: () => void;
  onAfterAction: () => void;
}) {
  const { t } = useTranslation();
  const story = useStory(id);

  if (story.isPending) {
    return (
      <>
        <Card className="p-5">
          <Skeleton className="h-10 w-2/3" />
          <Skeleton className="mt-4 h-96 w-full" />
        </Card>
        <Card className="p-5">
          <Skeleton className="h-64 w-full" />
        </Card>
      </>
    );
  }
  if (story.isError) {
    return (
      <Card className="xl:col-span-2">
        <ErrorState error={story.error} onRetry={() => void story.refetch()} />
        <p className="pb-6 text-center text-sm text-muted">
          <Link to="/admin/stories/review" className="text-primary hover:underline">
            {t("common.retry")}
          </Link>
        </p>
      </Card>
    );
  }
  return <StoryForm key={id} story={story.data} onNext={onNext} onPrev={onPrev} onAfterAction={onAfterAction} />;
}

interface Snapshot {
  title: string;
  summary: string | null;
  body: string;
  tags: string[];
  category_code?: string;
}

function parseTags(text: string): string[] {
  return text
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** คำนวณ patch เฉพาะฟิลด์ที่ต่างจากฉบับที่บันทึกล่าสุด */
function diffPatch(cur: Snapshot, last: Snapshot): StoryPatch | null {
  const patch: StoryPatch = {};
  if (cur.title !== last.title) patch.title = cur.title;
  if (cur.summary !== last.summary) patch.summary = cur.summary;
  if (cur.body !== last.body) patch.body = cur.body;
  if (JSON.stringify(cur.tags) !== JSON.stringify(last.tags)) patch.tags = cur.tags;
  if (cur.category_code && cur.category_code !== last.category_code) patch.category_code = cur.category_code;
  return Object.keys(patch).length > 0 ? patch : null;
}

type SaveState = { kind: "idle" } | { kind: "saving" } | { kind: "saved"; at: string } | { kind: "failed" };

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

function StoryForm({
  story,
  onNext,
  onPrev,
  onAfterAction,
}: {
  story: StoryDetailDto;
  onNext: () => void;
  onPrev: () => void;
  onAfterAction: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const role = useCurrentRole();
  const categories = useCategories();
  const update = useUpdateStory(story.id);
  const transition = useStoryTransition(story.id);
  const { mutateAsync: saveAsync } = update;
  const { mutateAsync: transitionAsync } = transition;

  const [title, setTitle] = useState(story.title);
  const [summary, setSummary] = useState(story.summary ?? "");
  const [body, setBody] = useState(story.body);
  const [tagsText, setTagsText] = useState(story.tags.join(", "));
  const [category, setCategory] = useState(story.category ?? "");
  const [tab, setTab] = useState<"edit" | "diff">("edit");
  const [save, setSave] = useState<SaveState>({ kind: "idle" });
  const [rejectOpen, setRejectOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState(false);

  const editable = story.status === "draft";

  const current: Snapshot = {
    title: title.trim(),
    summary: summary.trim() || null,
    body: body.trim(),
    tags: parseTags(tagsText),
    category_code: category || undefined,
  };
  const currentRef = useRef(current);
  currentRef.current = current;

  // ค่าล่าสุดที่ server ยืนยันแล้ว (เริ่มจากค่าที่โหลดมา)
  const lastSavedRef = useRef<Snapshot>({
    title: story.title,
    summary: story.summary ?? null,
    body: story.body,
    tags: story.tags,
    category_code: story.category ?? undefined,
  });

  const persist = useCallback(async (): Promise<boolean> => {
    const cur = currentRef.current;
    const patch = diffPatch(cur, lastSavedRef.current);
    if (!patch) return true;
    if (!cur.title) {
      setSave({ kind: "failed" });
      return false;
    }
    setSave({ kind: "saving" });
    try {
      await saveAsync(patch);
      lastSavedRef.current = cur;
      setSave({ kind: "saved", at: new Date().toISOString() });
      return true;
    } catch {
      setSave({ kind: "failed" });
      return false;
    }
  }, [saveAsync]);

  // autosave: debounce 1.5 วินาทีหลังแก้ไขล่าสุด
  useEffect(() => {
    if (!editable) return;
    if (!diffPatch(currentRef.current, lastSavedRef.current)) return;
    const timer = window.setTimeout(() => void persist(), AUTOSAVE_MS);
    return () => window.clearTimeout(timer);
  }, [title, summary, body, tagsText, category, editable, persist]);

  const errText = (e: unknown) => (e instanceof ApiError ? e.message : t("common.unknownError"));

  const approve = async () => {
    if (!(await persist())) return;
    try {
      await transitionAsync({ kind: "approve" });
      toast.success(t("page.storiesReview.approved", { id: story.id }));
      onAfterAction();
    } catch (e) {
      toast.error(errText(e));
    }
  };

  const doReject = async () => {
    if (!reason.trim()) {
      setReasonError(true);
      return;
    }
    try {
      await transitionAsync({ kind: "reject", reason: reason.trim() });
      toast.success(t("page.storiesReview.rejected", { id: story.id }));
      setRejectOpen(false);
      setReason("");
      onAfterAction();
    } catch (e) {
      toast.error(errText(e));
    }
  };

  const doPublish = async () => {
    try {
      const res = await transitionAsync({ kind: "publish" });
      const count = res.webhook_deliveries_enqueued ?? 0;
      toast.success(t("page.storiesReview.published", { count }));
      setPublishOpen(false);
    } catch (e) {
      toast.error(errText(e));
      setPublishOpen(false);
    }
  };

  // คีย์ลัด — ปิดเมื่อโฟกัสอยู่ในช่องพิมพ์หรือกด modifier
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (rejectOpen || publishOpen) return;
      if (e.key === "j" || e.key === "n") onNext();
      else if (e.key === "k") onPrev();
      else if (e.key === "a" && editable && can(role, "story.approve")) void approve();
      else if (e.key === "r" && (editable || story.status === "approved") && can(role, "story.reject")) setRejectOpen(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  const canEdit = editable && can(role, "story.edit");
  const canApprove = editable && can(role, "story.approve");
  const canReject = (editable || story.status === "approved") && can(role, "story.reject");
  const canPublish = story.status === "approved" && can(role, "story.publish");

  const saveText =
    save.kind === "saving"
      ? t("page.storiesReview.autosave.saving")
      : save.kind === "saved"
        ? t("page.storiesReview.autosave.saved", { time: new Date(save.at).toLocaleTimeString("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit" }) })
        : save.kind === "failed"
          ? t("page.storiesReview.autosave.failed")
          : "";

  return (
    <>
      <Card className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
          <div role="tablist" className="flex gap-1">
            {(["edit", "diff"] as const).map((k) => (
              <button
                key={k}
                role="tab"
                type="button"
                aria-selected={tab === k}
                onClick={() => setTab(k)}
                className={cx(
                  "-mb-px border-b-2 px-3 py-2 text-sm font-medium",
                  tab === k ? "border-primary text-primary" : "border-transparent text-muted hover:text-text",
                )}
              >
                {t(`page.storiesReview.tabs.${k}`)}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span role="status" aria-live="polite" className="text-xs text-muted">
              {saveText}
            </span>
            <StoryStatusBadge status={story.status} />
            {canReject && (
              <Button variant="secondary" onClick={() => setRejectOpen(true)}>
                {t("action.reject")}
              </Button>
            )}
            {canApprove && (
              <Button variant="primary" onClick={() => void approve()} loading={transition.isPending && transition.variables?.kind === "approve"}>
                {t("action.approve")}
              </Button>
            )}
            {canPublish && (
              <Button variant="primary" onClick={() => setPublishOpen(true)}>
                <Globe className="size-4" aria-hidden />
                {t("action.publish")}
              </Button>
            )}
          </div>
        </div>

        {tab === "diff" ? (
          <StoryDiff original={story.original} current={{ title, summary, body }} />
        ) : (
          <div className="flex flex-col gap-4 p-5">
            {!editable && <p className="rounded-md bg-surface-2 px-3 py-2 text-sm text-muted">{t("page.storiesReview.notEditable")}</p>}
            <Field label={t("page.storiesReview.fields.title")} htmlFor="sr-title" error={!title.trim() ? t("page.storiesReview.errors.titleRequired") : undefined}>
              <Input id="sr-title" value={title} onChange={(e) => setTitle(e.target.value)} disabled={!canEdit} />
            </Field>
            <Field label={t("page.storiesReview.fields.summary")} htmlFor="sr-summary">
              <Textarea id="sr-summary" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} disabled={!canEdit} />
            </Field>
            <Field label={t("page.storiesReview.fields.body")} htmlFor="sr-body">
              <Textarea id="sr-body" rows={14} className="min-h-64" value={body} onChange={(e) => setBody(e.target.value)} disabled={!canEdit} />
            </Field>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label={t("page.storiesReview.fields.category")} htmlFor="sr-category">
                <Select id="sr-category" value={category} onChange={(e) => setCategory(e.target.value)} disabled={!canEdit}>
                  {!story.category && <option value="">{t("common.dash")}</option>}
                  {(categories.data ?? []).map((c) => (
                    <option key={c.id} value={c.code}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t("page.storiesReview.fields.tags")} htmlFor="sr-tags">
                <Input id="sr-tags" value={tagsText} onChange={(e) => setTagsText(e.target.value)} disabled={!canEdit} />
              </Field>
            </div>
            <p className="text-xs text-muted">{t("page.storiesReview.shortcuts")}</p>
          </div>
        )}
        <div className="flex items-center justify-between border-t border-border px-5 py-3">
          <Button variant="ghost" onClick={onPrev} aria-label={t("action.previous")}>
            {t("action.previous")}
          </Button>
          <Button variant="ghost" onClick={onNext}>
            {t("action.next")}
          </Button>
        </div>
      </Card>

      <aside className="flex flex-col gap-4">
        <Card className="p-5">
          <h3 className="mb-3 text-sm font-semibold">{t("page.storiesReview.sources")}</h3>
          {story.sources.length === 0 ? (
            <p className="text-sm text-muted">{t("page.storiesReview.noSources")}</p>
          ) : (
            <ul className="flex flex-col gap-2 text-sm">
              {story.sources.map((s) => (
                <li key={s.source_url}>
                  <a href={s.source_url} target="_blank" rel="noopener noreferrer" className="flex items-start gap-2 text-primary hover:underline">
                    <ExternalLink className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                    <span className="min-w-0 break-words">{s.source_name}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-5">
          <h3 className="mb-3 text-sm font-semibold">{t("page.storiesReview.images")}</h3>
          {story.images.length === 0 ? (
            <p className="flex items-center gap-2 text-sm text-muted">
              <ImageOff className="size-4" aria-hidden />
              {t("page.storiesReview.noImages")}
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {story.images.map((img) => (
                <ProtectedImage key={img.url} src={img.url} alt="" />
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5 text-sm">
          <h3 className="mb-3 font-semibold">{t("page.storiesReview.meta")}</h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
            <dt className="text-muted">{t("page.storiesReview.updatedAt")}</dt>
            <dd>
              <ThaiTime iso={story.updated_at} />
            </dd>
            <dt className="text-muted">{t("page.storiesReview.rawCount")}</dt>
            <dd className="tabular-nums">{story.raw_items.length}</dd>
          </dl>
        </Card>
      </aside>

      <RejectDialog
        open={rejectOpen}
        reason={reason}
        onReason={(v) => {
          setReason(v);
          setReasonError(false);
        }}
        error={reasonError}
        loading={transition.isPending && transition.variables?.kind === "reject"}
        onConfirm={() => void doReject()}
        onCancel={() => setRejectOpen(false)}
      />

      <ConfirmDialog
        open={publishOpen}
        title={t("action.publish")}
        body={`${t("page.storiesReview.publishHint")} — #${story.id}`}
        confirmLabel={t("action.publish")}
        loading={transition.isPending && transition.variables?.kind === "publish"}
        onConfirm={() => void doPublish()}
        onCancel={() => setPublishOpen(false)}
      />
    </>
  );
}

function RejectDialog({
  open,
  reason,
  onReason,
  error,
  loading,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  reason: string;
  onReason: (v: string) => void;
  error: boolean;
  loading: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      title={t("page.storiesReview.rejectDialog.title")}
      footer={
        <>
          <Button variant="ghost" onClick={onCancel} disabled={loading}>
            {t("common.cancel")}
          </Button>
          <Button variant="danger" onClick={onConfirm} loading={loading}>
            {t("action.reject")}
          </Button>
        </>
      }
    >
      <Field
        label={t("page.storiesReview.rejectDialog.reasonLabel")}
        htmlFor="reject-reason"
        error={error ? t("page.storiesReview.rejectDialog.reasonRequired") : undefined}
      >
        <Textarea id="reject-reason" rows={4} value={reason} onChange={(e) => onReason(e.target.value)} />
      </Field>
    </Dialog>
  );
}