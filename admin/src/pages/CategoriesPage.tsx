import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { PageHeader } from "../components/admin/PageHeader";
import { ConfirmDialog } from "../components/admin/ConfirmDialog";
import { useToast } from "../components/admin/toast";
import { ThaiTime } from "../components/admin/status";
import { EmptyState, ErrorState, NeedApiKey } from "../components/admin/states";
import { Button, Card, Dialog, Field, Input, Skeleton } from "../components/ui";
import { can } from "../lib/admin/permissions";
import { useCurrentRole } from "../lib/admin/role";
import { useCategories, useCreateCategory, useDeleteCategory, useHasApiKey, useRenameCategory } from "../lib/queries";
import { ApiError } from "../lib/api";
import type { CategoryDto, CategoryUsageDetails } from "../lib/types";

const CODE_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export function CategoriesPage() {
  const { t } = useTranslation();
  const hasKey = useHasApiKey();
  const role = useCurrentRole();
  const categories = useCategories();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<CategoryDto | null>(null);
  const [deleting, setDeleting] = useState<CategoryDto | null>(null);

  const canCreate = can(role, "category.create");
  const canUpdate = can(role, "category.update");
  const canDelete = can(role, "category.delete");

  return (
    <>
      <PageHeader
        title={t("page.categories.title")}
        description={t("page.categories.description")}
        actions={
          canCreate ? (
            <Button variant="primary" onClick={() => setCreating(true)} disabled={!hasKey}>
              <Plus className="size-4" aria-hidden />
              {t("action.addCategory")}
            </Button>
          ) : (
            <Button variant="secondary" disabled title={t("action.requireRole", { role: "admin" })}>
              {t("action.addCategory")}
            </Button>
          )
        }
      />
      <Card>
        {!hasKey ? (
          <NeedApiKey />
        ) : categories.isPending ? (
          <div className="flex flex-col gap-2 p-5">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : categories.isError ? (
          <ErrorState error={categories.error} onRetry={() => void categories.refetch()} />
        ) : categories.data.length === 0 ? (
          <EmptyState title={t("page.categories.empty")} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-2 text-left text-xs text-muted">
                <tr>
                  <th className="px-5 py-2.5 font-medium">{t("page.categories.columns.code")}</th>
                  <th className="px-5 py-2.5 font-medium">{t("page.categories.columns.name")}</th>
                  <th className="px-5 py-2.5 font-medium">{t("page.categories.columns.created")}</th>
                  <th className="px-5 py-2.5 text-right font-medium">
                    <span className="sr-only">{t("common.edit")}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {categories.data.map((c) => (
                  <tr key={c.id} className="hover:bg-surface-2">
                    <td className="px-5 py-3 font-mono text-xs">{c.code}</td>
                    <td className="px-5 py-3">{c.name}</td>
                    <td className="px-5 py-3">
                      <ThaiTime iso={c.createdAt} />
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex justify-end gap-2">
                        <Button variant="secondary" className="h-8 px-3 text-xs" disabled={!canUpdate} onClick={() => setEditing(c)}>
                          <Pencil className="size-3.5" aria-hidden />
                          {t("common.edit")}
                        </Button>
                        <Button variant="secondary" className="h-8 px-3 text-xs" disabled={!canDelete} onClick={() => setDeleting(c)}>
                          <Trash2 className="size-3.5" aria-hidden />
                          {t("action.delete")}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="border-t border-border px-5 py-2 text-xs text-muted">{t("common.count", { count: categories.data.length })}</p>
          </div>
        )}
      </Card>
      {creating && <CreateCategoryDialog onClose={() => setCreating(false)} />}
      {editing && <RenameCategoryDialog category={editing} onClose={() => setEditing(null)} />}
      {deleting && <DeleteCategoryDialog category={deleting} onClose={() => setDeleting(null)} />}
    </>
  );
}

function CreateCategoryDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const create = useCreateCategory();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [touched, setTouched] = useState(false);

  const codeError = touched && !CODE_RE.test(code) ? t("page.categories.errors.code") : undefined;
  const nameError = touched && !name.trim() ? t("page.categories.errors.name") : undefined;
  const valid = CODE_RE.test(code) && name.trim().length > 0;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!valid) return;
    create.mutate(
      { code, name: name.trim() },
      {
        onSuccess: () => {
          toast.success(t("page.categories.created"));
          onClose();
        },
        onError: (err) => toast.error(err instanceof ApiError ? err.message : t("common.unknownError")),
      },
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t("page.categories.createTitle")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" type="submit" form="create-category" loading={create.isPending}>
            {t("action.create")}
          </Button>
        </>
      }
    >
      <form id="create-category" onSubmit={submit} className="flex flex-col gap-4">
        <Field label={t("page.categories.fields.code")} htmlFor="cat-code" error={codeError} hint={t("page.categories.codeImmutable")}>
          <Input id="cat-code" value={code} onChange={(e) => setCode(e.target.value.toLowerCase())} autoComplete="off" />
        </Field>
        <Field label={t("page.categories.fields.name")} htmlFor="cat-name" error={nameError}>
          <Input id="cat-name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      </form>
    </Dialog>
  );
}

function RenameCategoryDialog({ category, onClose }: { category: CategoryDto; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const rename = useRenameCategory();
  const [name, setName] = useState(category.name);
  const valid = name.trim().length > 0 && name.trim() !== category.name;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    rename.mutate(
      { id: category.id, name: name.trim() },
      {
        onSuccess: () => {
          toast.success(t("page.categories.renamed"));
          onClose();
        },
        onError: (err) => toast.error(err instanceof ApiError ? err.message : t("common.unknownError")),
      },
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={`${t("common.edit")} — ${category.code}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" type="submit" form="rename-category" loading={rename.isPending} disabled={!valid}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <form id="rename-category" onSubmit={submit} className="flex flex-col gap-4">
        <Field label={t("page.categories.fields.code")} htmlFor="ren-code" hint={t("page.categories.codeImmutable")}>
          <Input id="ren-code" value={category.code} readOnly disabled className="font-mono" />
        </Field>
        <Field label={t("page.categories.fields.name")} htmlFor="ren-name">
          <Input id="ren-name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      </form>
    </Dialog>
  );
}

function DeleteCategoryDialog({ category, onClose }: { category: CategoryDto; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const del = useDeleteCategory();
  const [blocked, setBlocked] = useState<CategoryUsageDetails | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const doDelete = () => {
    del.mutate(category.id, {
      onSuccess: () => {
        toast.success(t("page.categories.deleted"));
        onClose();
      },
      onError: (err) => {
        if (err instanceof ApiError && err.code === "category_in_use") {
          setBlocked(err.details as CategoryUsageDetails);
          return;
        }
        setErrorMsg(err instanceof ApiError ? err.message : t("common.unknownError"));
      },
    });
  };

  if (blocked) {
    return (
      <Dialog
        open
        onClose={onClose}
        title={t("page.categories.deleteBlockedTitle")}
        footer={
          <Button variant="primary" onClick={onClose}>
            {t("common.close")}
          </Button>
        }
      >
        <div className="flex flex-col gap-3 text-sm">
          <p>{t("page.categories.deleteBlockedBody", { code: category.code })}</p>
          <ul className="list-disc space-y-1 pl-5 text-muted">
            <li>{t("page.categories.usage.stories", { count: blocked.stories })}</li>
            <li>{t("page.categories.usage.rawItems", { count: blocked.raw_items })}</li>
            <li>{t("page.categories.usage.consumerLinks", { count: blocked.consumer_links })}</li>
            <li>{t("page.categories.usage.subscriptions", { count: blocked.webhook_subscriptions })}</li>
          </ul>
        </div>
      </Dialog>
    );
  }

  return (
    <ConfirmDialog
      open
      title={t("page.categories.deleteTitle")}
      body={
        <>
          <p>{t("page.categories.deleteBody", { code: category.code })}</p>
          {errorMsg && (
            <p role="alert" className="mt-2 text-danger">
              {errorMsg}
            </p>
          )}
        </>
      }
      confirmLabel={t("action.delete")}
      danger
      loading={del.isPending}
      onConfirm={doDelete}
      onCancel={onClose}
    />
  );
}
