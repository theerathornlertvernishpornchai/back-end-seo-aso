import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Plus } from "lucide-react";
import { PageHeader } from "../components/admin/PageHeader";
import { useToast } from "../components/admin/toast";
import { ThaiTime } from "../components/admin/status";
import { EmptyState, ErrorState, NeedApiKey } from "../components/admin/states";
import { Button, Card, Dialog, Field, Input, Skeleton } from "../components/ui";
import { can } from "../lib/admin/permissions";
import { useCurrentRole } from "../lib/admin/role";
import { useCategories, useCreateCategory, useHasApiKey } from "../lib/queries";
import { ApiError } from "../lib/api";

const CODE_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export function CategoriesPage() {
  const { t } = useTranslation();
  const hasKey = useHasApiKey();
  const role = useCurrentRole();
  const categories = useCategories();
  const [open, setOpen] = useState(false);

  const canCreate = can(role, "category.create");

  return (
    <>
      <PageHeader
        title={t("page.categories.title")}
        description={t("page.categories.description")}
        actions={
          canCreate ? (
            <Button variant="primary" onClick={() => setOpen(true)} disabled={!hasKey}>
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
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="border-t border-border px-5 py-2 text-xs text-muted">{t("common.count", { count: categories.data.length })}</p>
          </div>
        )}
      </Card>
      {open && <CreateCategoryDialog onClose={() => setOpen(false)} />}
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
          toast.success(t("page.categories.createTitle"));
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
        <Field label={t("page.categories.fields.code")} htmlFor="cat-code" error={codeError}>
          <Input id="cat-code" value={code} onChange={(e) => setCode(e.target.value.toLowerCase())} autoComplete="off" />
        </Field>
        <Field label={t("page.categories.fields.name")} htmlFor="cat-name" error={nameError}>
          <Input id="cat-name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      </form>
    </Dialog>
  );
}
