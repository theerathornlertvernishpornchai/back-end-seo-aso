import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { PencilLine, Plus } from "lucide-react";
import { PageHeader } from "../components/admin/PageHeader";
import { EmptyState, ErrorState, NeedApiKey } from "../components/admin/states";
import { ThaiTime } from "../components/admin/status";
import { useToast } from "../components/admin/toast";
import { ApiError } from "../lib/api";
import { Button, Card, Dialog, Field, Input, Skeleton } from "../components/ui";
import { can } from "../lib/admin/permissions";
import { useCurrentRole } from "../lib/admin/role";
import { useCategories, useConsumers, useCreateConsumer, useHasApiKey, useSetConsumerCategories } from "../lib/queries";
import type { ConsumerDto } from "../lib/types";

/** Consumers (สเปก §6.2): รายการ + สร้าง + กำหนดหมวดที่อ่านได้ */
export function ConsumersPage() {
  const { t } = useTranslation();
  const hasKey = useHasApiKey();
  const role = useCurrentRole();
  const canCreate = can(role, "consumer.create");
  const canSetCats = can(role, "consumer.set_categories");
  const consumers = useConsumers();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<ConsumerDto | null>(null);

  return (
    <>
      <PageHeader
        title={t("page.consumers.title")}
        description={t("page.consumers.description")}
        actions={
          <Button variant="primary" onClick={() => setCreating(true)} disabled={!hasKey || !canCreate}>
            <Plus className="size-4" aria-hidden />
            {t("page.consumers.createTitle")}
          </Button>
        }
      />
      <Card>
        {!hasKey ? (
          <NeedApiKey />
        ) : consumers.isPending ? (
          <div className="flex flex-col gap-2 p-5">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : consumers.isError ? (
          <ErrorState error={consumers.error} onRetry={() => void consumers.refetch()} />
        ) : consumers.data.length === 0 ? (
          <EmptyState title={t("page.consumers.empty")} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-2 text-left text-xs text-muted">
                <tr>
                  <th className="px-5 py-2.5 font-medium">{t("page.consumers.columns.id")}</th>
                  <th className="px-5 py-2.5 font-medium">{t("page.consumers.columns.name")}</th>
                  <th className="px-5 py-2.5 font-medium">{t("page.consumers.columns.categories")}</th>
                  <th className="px-5 py-2.5 font-medium">{t("page.consumers.columns.keys")}</th>
                  <th className="px-5 py-2.5 font-medium">{t("page.consumers.columns.created")}</th>
                  <th className="px-5 py-2.5">
                    <span className="sr-only">{t("common.edit")}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {consumers.data.map((c) => (
                  <tr key={c.id} className="hover:bg-surface-2">
                    <td className="px-5 py-3 font-mono text-xs">#{c.id}</td>
                    <td className="px-5 py-3 font-medium">{c.name}</td>
                    <td className="px-5 py-3">
                      {c.category_codes.length === 0 ? (
                        <span className="text-muted">{t("page.consumers.noCategories")}</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {c.category_codes.map((code) => (
                            <span key={code} className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-xs">
                              {code}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3 tabular-nums">{c.active_key_count}</td>
                    <td className="px-5 py-3">
                      <ThaiTime iso={c.created_at} />
                    </td>
                    <td className="px-5 py-3 text-right">
                      <Button variant="secondary" className="h-8 px-3 text-xs" onClick={() => setEditing(c)} disabled={!canSetCats}>
                        <PencilLine className="size-3.5" aria-hidden />
                        {t("page.consumers.setCategories")}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="border-t border-border px-5 py-2 text-xs text-muted">{t("common.count", { count: consumers.data.length })}</p>
          </div>
        )}
      </Card>

      {creating && <CreateConsumerDialog onClose={() => setCreating(false)} />}
      {editing && <SetCategoriesDialog consumer={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

function CreateConsumerDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const create = useCreateConsumer();
  const [name, setName] = useState("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    create.mutate(
      { name: name.trim() },
      {
        onSuccess: (c) => {
          toast.success(t("page.consumers.created", { id: c.id }));
          onClose();
        },
        onError: (err) => toast.error(errorText(err, t("common.unknownError"))),
      },
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t("page.consumers.createTitle")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" type="submit" form="create-consumer" loading={create.isPending} disabled={!name.trim()}>
            {t("action.create")}
          </Button>
        </>
      }
    >
      <form id="create-consumer" onSubmit={submit}>
        <Field label={t("page.consumers.fields.name")} htmlFor="consumer-name">
          <Input id="consumer-name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      </form>
    </Dialog>
  );
}

function SetCategoriesDialog({ consumer, onClose }: { consumer: ConsumerDto; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const categories = useCategories();
  const setCats = useSetConsumerCategories();
  const [selected, setSelected] = useState<string[]>(consumer.category_codes);

  const save = () => {
    setCats.mutate(
      { consumerId: consumer.id, categoryCodes: selected },
      {
        onSuccess: () => {
          toast.success(t("page.consumers.savedCategories"));
          onClose();
        },
        onError: (err) => toast.error(errorText(err, t("common.unknownError"))),
      },
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={`${t("page.consumers.setCategories")} — ${consumer.name}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={save} loading={setCats.isPending}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      {categories.isPending ? (
        <Skeleton className="h-24 w-full" />
      ) : categories.isError ? (
        <ErrorState error={categories.error} onRetry={() => void categories.refetch()} />
      ) : (categories.data ?? []).length === 0 ? (
        <p className="text-sm text-muted">{t("page.categories.empty")}</p>
      ) : (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">{t("page.consumers.fields.categories")}</legend>
          {(categories.data ?? []).map((c) => (
            <label key={c.id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-[var(--primary)]"
                checked={selected.includes(c.code)}
                onChange={(e) => setSelected((cur) => (e.target.checked ? [...cur, c.code] : cur.filter((x) => x !== c.code)))}
              />
              <span>{c.name}</span>
              <span className="font-mono text-xs text-muted">{c.code}</span>
            </label>
          ))}
          <p className="mt-2 text-xs text-muted">{t("page.consumers.replaceNote")}</p>
        </fieldset>
      )}
    </Dialog>
  );
}
