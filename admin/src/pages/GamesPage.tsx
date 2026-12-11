import { Fragment, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronRight, Download, Plus, Trash2, Upload } from "lucide-react";
import { PageHeader } from "../components/admin/PageHeader";
import { ConfirmDialog } from "../components/admin/ConfirmDialog";
import { useToast } from "../components/admin/toast";
import { ThaiTime } from "../components/admin/status";
import { EmptyState, ErrorState, NeedApiKey } from "../components/admin/states";
import { DropZone } from "../components/admin/deploy/DropZone";
import { Badge, Button, Card, Dialog, Field, Input, Select, Skeleton, Textarea } from "../components/ui";
import { can } from "../lib/admin/permissions";
import { useCurrentRole } from "../lib/admin/role";
import { ApiError } from "../lib/api";
import { formatBytes } from "../lib/format";
import {
  GAME_MAX_UPLOAD_BYTES,
  GAME_SLUG_RE,
  downloadGameVersion,
  useCreateGame,
  useDeleteGame,
  useGames,
  usePublishGame,
  useUnpublishGame,
  uploadGameVersion,
  type GameDto,
} from "../lib/games";
import { useCategories, useHasAccess } from "../lib/queries";
import { useQueryClient } from "@tanstack/react-query";

function messageOf(err: unknown, fallback: string): string {
  return err instanceof ApiError && err.status !== 500 ? err.message : fallback;
}

export function GamesPage() {
  const { t } = useTranslation();
  const toast = useToast();
  const hasKey = useHasAccess();
  const role = useCurrentRole();
  const games = useGames();
  const unpublish = useUnpublishGame();

  const [creating, setCreating] = useState(false);
  const [uploading, setUploading] = useState<GameDto | null>(null);
  const [publishing, setPublishing] = useState<GameDto | null>(null);
  const [deleting, setDeleting] = useState<GameDto | null>(null);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  const canEdit = can(role, "game.edit");
  const canPublish = can(role, "game.publish");

  const toggle = (id: number) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <>
      <PageHeader
        title={t("page.games.title")}
        description={t("page.games.description")}
        actions={
          <Button variant="primary" onClick={() => setCreating(true)} disabled={!hasKey || !canEdit}>
            <Plus className="size-4" aria-hidden />
            {t("page.games.add")}
          </Button>
        }
      />
      <Card>
        {!hasKey ? (
          <NeedApiKey />
        ) : games.isPending ? (
          <div className="flex flex-col gap-2 p-5">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : games.isError ? (
          <ErrorState error={games.error} onRetry={() => void games.refetch()} />
        ) : games.data.length === 0 ? (
          <EmptyState title={t("page.games.empty")} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-2 text-left text-xs text-muted">
                <tr>
                  <th className="px-5 py-2.5 font-medium">{t("page.games.columns.game")}</th>
                  <th className="px-5 py-2.5 font-medium">{t("page.games.columns.category")}</th>
                  <th className="px-5 py-2.5 font-medium">{t("page.games.columns.status")}</th>
                  <th className="px-5 py-2.5 font-medium">{t("page.games.columns.version")}</th>
                  <th className="px-5 py-2.5 font-medium">{t("page.games.columns.updated")}</th>
                  <th className="px-5 py-2.5 text-right font-medium">
                    <span className="sr-only">{t("common.edit")}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {games.data.map((g) => {
                  const active = g.versions.find((v) => v.id === g.active_version_id);
                  const open = expanded.has(g.id);
                  return (
                    <Fragment key={g.id}>
                      <tr className="hover:bg-surface-2">
                        <td className="px-5 py-3">
                          <button
                            type="button"
                            className="flex items-center gap-1.5 text-left font-medium"
                            aria-expanded={open}
                            onClick={() => toggle(g.id)}
                          >
                            {open ? <ChevronDown className="size-4" aria-hidden /> : <ChevronRight className="size-4" aria-hidden />}
                            {g.title}
                          </button>
                          <p className="ml-[22px] font-mono text-xs text-muted">{g.slug}</p>
                        </td>
                        <td className="px-5 py-3">{g.category.name}</td>
                        <td className="px-5 py-3">
                          <Badge tone={g.status === "published" ? "success" : "muted"}>{t(`page.games.status.${g.status}`)}</Badge>
                        </td>
                        <td className="px-5 py-3 text-muted">
                          {active ? `v${active.version} · ${formatBytes(active.bytes)}` : g.versions.length > 0 ? t("page.games.notPublishedYet") : t("page.games.noVersion")}
                        </td>
                        <td className="px-5 py-3">
                          <ThaiTime iso={g.updated_at} />
                        </td>
                        <td className="px-5 py-3">
                          <div className="flex flex-wrap justify-end gap-2">
                            <Button variant="secondary" className="h-8 px-3 text-xs" disabled={!canEdit} onClick={() => setUploading(g)}>
                              <Upload className="size-3.5" aria-hidden />
                              {t("page.games.upload.button")}
                            </Button>
                            <Button variant="secondary" className="h-8 px-3 text-xs" disabled={!canPublish || g.versions.length === 0} onClick={() => setPublishing(g)}>
                              {g.status === "published" ? t("page.games.publish.switch") : t("action.publish")}
                            </Button>
                            {g.status === "published" && (
                              <Button
                                variant="secondary"
                                className="h-8 px-3 text-xs"
                                disabled={!canPublish || unpublish.isPending}
                                onClick={() =>
                                  unpublish.mutate(g.id, {
                                    onSuccess: () => toast.success(t("page.games.unpublish.done")),
                                    onError: (err) => toast.error(messageOf(err, t("common.unknownError"))),
                                  })
                                }
                              >
                                {t("page.games.unpublish.button")}
                              </Button>
                            )}
                            <Button variant="secondary" className="h-8 px-3 text-xs" disabled={!canPublish || g.status === "published"} title={g.status === "published" ? t("page.games.delete.blocked") : undefined} onClick={() => setDeleting(g)}>
                              <Trash2 className="size-3.5" aria-hidden />
                              {t("action.delete")}
                            </Button>
                          </div>
                        </td>
                      </tr>
                      {open && (
                        <tr className="bg-surface-2">
                          <td colSpan={6} className="px-5 py-3">
                            {g.versions.length === 0 ? (
                              <p className="text-xs text-muted">{t("page.games.noVersion")}</p>
                            ) : (
                              <ul className="flex flex-col gap-1.5 text-xs">
                                {g.versions.map((v) => (
                                  <li key={v.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                    <span className="font-mono font-medium">v{v.version}</span>
                                    {v.id === g.active_version_id && <Badge tone="info">{t("page.games.active")}</Badge>}
                                    <span className="text-muted">
                                      {formatBytes(v.bytes)} · {t("page.games.files", { count: v.file_count })}
                                      {v.root_prefix ? ` · ${t("page.games.rootPrefix", { prefix: v.root_prefix })}` : ""}
                                    </span>
                                    <span className="font-mono text-muted" title={v.sha256}>
                                      {v.sha256.slice(0, 12)}
                                    </span>
                                    <ThaiTime iso={v.created_at} />
                                    {v.notes && <span className="text-muted">— {v.notes}</span>}
                                    <Button
                                      variant="ghost"
                                      className="ml-auto h-7 px-2 text-xs"
                                      onClick={() =>
                                        void downloadGameVersion(g.id, v.version, `${g.slug}-v${v.version}.zip`).catch((err: unknown) =>
                                          toast.error(messageOf(err, t("common.unknownError"))),
                                        )
                                      }
                                    >
                                      <Download className="size-3.5" aria-hidden />
                                      {t("page.games.download")}
                                    </Button>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
            <p className="border-t border-border px-5 py-2 text-xs text-muted">{t("common.count", { count: games.data.length })}</p>
          </div>
        )}
      </Card>
      {creating && <CreateGameDialog onClose={() => setCreating(false)} />}
      {uploading && <UploadVersionDialog game={uploading} onClose={() => setUploading(null)} />}
      {publishing && <PublishDialog game={publishing} onClose={() => setPublishing(null)} />}
      {deleting && <DeleteGameDialog game={deleting} onClose={() => setDeleting(null)} />}
    </>
  );
}

function CreateGameDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const create = useCreateGame();
  const categories = useCategories();
  const [slug, setSlug] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("");
  const [tags, setTags] = useState("");
  const [touched, setTouched] = useState(false);

  const slugOk = GAME_SLUG_RE.test(slug);
  const valid = slugOk && title.trim().length > 0 && category !== "";

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!valid) return;
    create.mutate(
      {
        slug,
        title: title.trim(),
        description: description.trim() || undefined,
        category_code: category,
        tags: tags.split(",").map((s) => s.trim()).filter(Boolean),
      },
      {
        onSuccess: () => {
          toast.success(t("page.games.create.created"));
          onClose();
        },
        onError: (err) => toast.error(messageOf(err, t("common.unknownError"))),
      },
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t("page.games.create.title")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" type="submit" form="create-game" loading={create.isPending}>
            {t("action.create")}
          </Button>
        </>
      }
    >
      <form id="create-game" onSubmit={submit} className="flex flex-col gap-4">
        <Field label={t("page.games.create.title_label")} htmlFor="game-title" error={touched && !title.trim() ? t("page.games.create.titleError") : undefined}>
          <Input id="game-title" value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label={t("page.games.create.slug")} htmlFor="game-slug" hint={t("page.games.create.slugHint")} error={touched && !slugOk ? t("page.games.create.slugError") : undefined}>
          <Input id="game-slug" value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase())} autoComplete="off" className="font-mono" />
        </Field>
        <Field label={t("page.games.create.category")} htmlFor="game-category" hint={t("page.games.create.categoryHint")} error={touched && !category ? t("page.games.create.categoryError") : undefined}>
          <Select id="game-category" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">{t("page.games.create.categoryPlaceholder")}</option>
            {categories.data?.map((c) => (
              <option key={c.id} value={c.code}>
                {c.name} ({c.code})
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("page.games.create.description")} htmlFor="game-desc">
          <Textarea id="game-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <Field label={t("page.games.create.tags")} htmlFor="game-tags" hint={t("page.games.create.tagsHint")}>
          <Input id="game-tags" value={tags} onChange={(e) => setTags(e.target.value)} />
        </Field>
      </form>
    </Dialog>
  );
}

function UploadVersionDialog({ game, onClose }: { game: GameDto; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [notes, setNotes] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = progress !== null;

  const start = () => {
    if (!file) return;
    setError(null);
    setProgress(0);
    uploadGameVersion(game.id, file, notes, setProgress)
      .then((v) => {
        toast.success(t("page.games.upload.done", { version: v.version }));
        void qc.invalidateQueries({ queryKey: ["games"] });
        onClose();
      })
      .catch((err: unknown) => {
        setProgress(null);
        setError(messageOf(err, t("common.unknownError")));
      });
  };

  return (
    <Dialog
      open
      onClose={busy ? () => undefined : onClose}
      title={t("page.games.upload.title", { title: game.title })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={start} disabled={!file} loading={busy}>
            {t("page.games.upload.start")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">{t("page.games.upload.hint")}</p>
        <DropZone file={file} onFile={setFile} disabled={busy} maxBytes={GAME_MAX_UPLOAD_BYTES} />
        <Field label={t("page.games.upload.notes")} htmlFor="game-notes">
          <Input id="game-notes" value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} disabled={busy} />
        </Field>
        {progress !== null && (
          <div aria-live="polite">
            <div className="mb-1 flex justify-between text-xs text-muted">
              <span>{t("page.games.upload.uploading")}</span>
              <span>{progress}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-surface-2">
              <div className="h-full bg-primary transition-[width]" style={{ width: `${progress}%` }} />
            </div>
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}

function PublishDialog({ game, onClose }: { game: GameDto; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const publish = usePublishGame();
  const latest = game.versions[0]!; // เรียงจากใหม่ไปเก่าแล้วจาก API
  const [version, setVersion] = useState(String(game.versions.find((v) => v.id === game.active_version_id)?.version ?? latest.version));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    publish.mutate(
      { id: game.id, version: Number(version) },
      {
        onSuccess: () => {
          toast.success(t("page.games.publish.done"));
          onClose();
        },
        onError: (err) => toast.error(messageOf(err, t("common.unknownError"))),
      },
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t("page.games.publish.title", { title: game.title })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" type="submit" form="publish-game" loading={publish.isPending}>
            {t("action.publish")}
          </Button>
        </>
      }
    >
      <form id="publish-game" onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-sm text-muted">{t("page.games.publish.body")}</p>
        <Field label={t("page.games.publish.pick")} htmlFor="publish-version">
          <Select id="publish-version" value={version} onChange={(e) => setVersion(e.target.value)}>
            {game.versions.map((v) => (
              <option key={v.id} value={v.version}>
                v{v.version} · {formatBytes(v.bytes)}
                {v.notes ? ` — ${v.notes}` : ""}
              </option>
            ))}
          </Select>
        </Field>
      </form>
    </Dialog>
  );
}

function DeleteGameDialog({ game, onClose }: { game: GameDto; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const del = useDeleteGame();
  return (
    <ConfirmDialog
      open
      title={t("page.games.delete.title")}
      body={<p>{t("page.games.delete.body", { title: game.title, slug: game.slug })}</p>}
      confirmLabel={t("action.delete")}
      danger
      loading={del.isPending}
      onCancel={onClose}
      onConfirm={() =>
        del.mutate(game.id, {
          onSuccess: () => {
            toast.success(t("page.games.delete.done"));
            onClose();
          },
          onError: (err) => toast.error(messageOf(err, t("common.unknownError"))),
        })
      }
    />
  );
}
