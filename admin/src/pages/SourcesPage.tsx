import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { PageHeader } from "../components/admin/PageHeader";
import { EmptyState, ErrorState, NeedApiKey } from "../components/admin/states";
import { ThaiTime } from "../components/admin/status";
import { useToast } from "../components/admin/toast";
import { Badge, Button, Card, CardHeader, Field, Input, Skeleton } from "../components/ui";
import { ApiError } from "../lib/api";
import { can } from "../lib/admin/permissions";
import { useCurrentRole } from "../lib/admin/role";
import { useAdminHealth, useAgents, useCreateAgent, useHasAccess } from "../lib/queries";

const CODE_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

/** แหล่งข่าว & บอท (สเปก §6.2): รายการบอท + สถานะการ ingest ล่าสุด (จาก health) + เพิ่มบอทใหม่ */
export function SourcesPage() {
  const { t } = useTranslation();
  const hasKey = useHasAccess();
  const role = useCurrentRole();
  const agents = useAgents();
  const health = useAdminHealth();
  const canCreate = can(role, "agent.create");

  const lastByCode = new Map((health.data?.checks.agents ?? []).map((a) => [a.code, a]));

  return (
    <>
      <PageHeader title={t("page.sources.title")} description={t("page.sources.description")} />
      {!hasKey ? (
        <Card>
          <NeedApiKey />
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <Card>
            <CardHeader title={t("page.sources.listTitle")} description={t("page.sources.listHint")} />
            {agents.isPending ? (
              <div className="flex flex-col gap-2 p-5">
                {Array.from({ length: 3 }).map((_, i) => (
                  <Skeleton key={i} className="h-10 w-full" />
                ))}
              </div>
            ) : agents.isError ? (
              <ErrorState error={agents.error} onRetry={() => void agents.refetch()} />
            ) : agents.data.length === 0 ? (
              <EmptyState title={t("page.sources.empty")} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-surface-2 text-left text-xs text-muted">
                    <tr>
                      <th className="px-5 py-2.5 font-medium">{t("page.sources.columns.code")}</th>
                      <th className="px-5 py-2.5 font-medium">{t("page.sources.columns.name")}</th>
                      <th className="px-5 py-2.5 font-medium">{t("page.sources.columns.lastIngest")}</th>
                      <th className="px-5 py-2.5 font-medium">{t("page.sources.columns.state")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {agents.data.map((a) => {
                      const h = lastByCode.get(a.code);
                      return (
                        <tr key={a.id} className="hover:bg-surface-2">
                          <td className="px-5 py-3 font-mono text-xs">{a.code}</td>
                          <td className="px-5 py-3 font-medium">{a.name}</td>
                          <td className="px-5 py-3">
                            {health.isPending ? (
                              <Skeleton className="h-4 w-24" />
                            ) : h?.last_ingest_at ? (
                              <ThaiTime iso={h.last_ingest_at} mode="relative" />
                            ) : (
                              <span className="text-muted">{t("page.sources.neverIngested")}</span>
                            )}
                          </td>
                          <td className="px-5 py-3">
                            {h ? (
                              <Badge tone={h.stale ? "warning" : "success"}>{h.stale ? t("page.sources.stale") : t("page.sources.active")}</Badge>
                            ) : (
                              <span className="text-muted">{t("common.dash")}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <p className="border-t border-border px-5 py-2 text-xs text-muted">
                  {t("page.sources.keyHint")}{" "}
                  <Link to="/admin/api-keys" className="text-primary hover:underline">
                    {t("nav.item.apiKeys")}
                  </Link>
                </p>
              </div>
            )}
          </Card>

          <CreateAgentCard disabled={!canCreate} />
        </div>
      )}
    </>
  );
}

function CreateAgentCard({ disabled }: { disabled: boolean }) {
  const { t } = useTranslation();
  const toast = useToast();
  const create = useCreateAgent();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [touched, setTouched] = useState(false);

  const codeOk = CODE_RE.test(code);
  const valid = codeOk && name.trim().length > 0;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!valid) return;
    create.mutate(
      { code, name: name.trim() },
      {
        onSuccess: () => {
          toast.success(t("page.sources.created"));
          setCode("");
          setName("");
          setTouched(false);
        },
        onError: (err) => toast.error(err instanceof ApiError ? err.message : t("common.unknownError")),
      },
    );
  };

  return (
    <Card>
      <CardHeader title={t("page.sources.createTitle")} />
      <form onSubmit={submit} className="flex flex-col gap-4 p-5">
        <Field label={t("page.sources.fields.code")} htmlFor="agent-code" error={touched && !codeOk ? t("page.sources.errors.code") : undefined}>
          <Input
            id="agent-code"
            value={code}
            onChange={(e) => setCode(e.target.value.toLowerCase())}
            disabled={disabled}
            autoComplete="off"
          />
        </Field>
        <Field label={t("page.sources.fields.name")} htmlFor="agent-name" error={touched && !name.trim() ? t("page.sources.errors.name") : undefined}>
          <Input id="agent-name" value={name} onChange={(e) => setName(e.target.value)} disabled={disabled} />
        </Field>
        <div>
          <Button type="submit" variant="primary" loading={create.isPending} disabled={disabled}>
            {t("action.create")}
          </Button>
        </div>
      </form>
    </Card>
  );
}
