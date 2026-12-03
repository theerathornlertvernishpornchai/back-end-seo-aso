import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { PageHeader } from "../components/admin/PageHeader";
import { NeedApiKey, PendingApi } from "../components/admin/states";
import { useToast } from "../components/admin/toast";
import { ApiError } from "../lib/api";
import { Button, Card, CardHeader, Field, Input, cx } from "../components/ui";
import { can } from "../lib/admin/permissions";
import { useCurrentRole } from "../lib/admin/role";
import { useCategories, useCreateConsumer, useHasApiKey, useSetConsumerCategories } from "../lib/queries";

/**
 * Consumers: มีได้แค่สร้างและกำหนดหมวด (ยังไม่มี GET list) — ตาม endpoint ที่มีใน api/
 */
export function ConsumersPage() {
  const { t } = useTranslation();
  const hasKey = useHasApiKey();
  const role = useCurrentRole();
  const canManage = can(role, "consumer.create");

  return (
    <>
      <PageHeader title={t("page.consumers.title")} description={t("page.consumers.description")} />
      {!hasKey ? (
        <Card>
          <NeedApiKey />
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <CreateConsumerCard disabled={!canManage} />
          <SetCategoriesCard disabled={!canManage} />
        </div>
      )}
      <Card className="mt-6">
        <PendingApi message={t("page.consumers.listPending")} />
      </Card>
    </>
  );
}

function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

function CreateConsumerCard({ disabled }: { disabled: boolean }) {
  const { t } = useTranslation();
  const toast = useToast();
  const create = useCreateConsumer();
  const [name, setName] = useState("");
  const [createdId, setCreatedId] = useState<number | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    create.mutate(
      { name: name.trim() },
      {
        onSuccess: (c) => {
          setCreatedId(c.id);
          setName("");
          toast.success(t("page.consumers.created", { id: c.id }));
        },
        onError: (err) => toast.error(errorText(err, t("common.unknownError"))),
      },
    );
  };

  return (
    <Card>
      <CardHeader title={t("page.consumers.createTitle")} />
      <form onSubmit={submit} className="flex flex-col gap-4 p-5">
        <Field label={t("page.consumers.fields.name")} htmlFor="consumer-name">
          <Input id="consumer-name" value={name} onChange={(e) => setName(e.target.value)} disabled={disabled} />
        </Field>
        {createdId !== null && (
          <p className={cx("text-sm text-muted")}>
            {t("page.consumers.fields.id")}: <span className="font-mono">{createdId}</span>
          </p>
        )}
        <div>
          <Button type="submit" variant="primary" loading={create.isPending} disabled={disabled || !name.trim()}>
            {t("action.create")}
          </Button>
        </div>
      </form>
    </Card>
  );
}

function SetCategoriesCard({ disabled }: { disabled: boolean }) {
  const { t } = useTranslation();
  const toast = useToast();
  const categories = useCategories();
  const setCats = useSetConsumerCategories();
  const [consumerId, setConsumerId] = useState("");
  const [selected, setSelected] = useState<string[]>([]);

  const id = Number(consumerId);
  const valid = Number.isInteger(id) && id > 0;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setCats.mutate(
      { consumerId: id, categoryCodes: selected },
      {
        onSuccess: () => toast.success(t("page.consumers.setCategories")),
        onError: (err) => toast.error(errorText(err, t("common.unknownError"))),
      },
    );
  };

  return (
    <Card>
      <CardHeader title={t("page.consumers.setCategories")} />
      <form onSubmit={submit} className="flex flex-col gap-4 p-5">
        <Field label={t("page.consumers.fields.id")} htmlFor="consumer-id">
          <Input
            id="consumer-id"
            inputMode="numeric"
            value={consumerId}
            onChange={(e) => setConsumerId(e.target.value.replace(/\D/g, ""))}
            disabled={disabled}
          />
        </Field>
        <fieldset className="flex flex-col gap-2" disabled={disabled}>
          <legend className="mb-1.5 text-sm font-medium">{t("page.consumers.fields.categories")}</legend>
          {categories.data?.length ? (
            categories.data.map((c) => (
              <label key={c.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--primary)]"
                  checked={selected.includes(c.code)}
                  onChange={(e) =>
                    setSelected((cur) => (e.target.checked ? [...cur, c.code] : cur.filter((x) => x !== c.code)))
                  }
                />
                <span>{c.name}</span>
                <span className="font-mono text-xs text-muted">{c.code}</span>
              </label>
            ))
          ) : (
            <p className="text-sm text-muted">{t("page.categories.empty")}</p>
          )}
        </fieldset>
        <div>
          <Button type="submit" variant="primary" loading={setCats.isPending} disabled={disabled || !valid}>
            {t("common.save")}
          </Button>
        </div>
      </form>
    </Card>
  );
}
