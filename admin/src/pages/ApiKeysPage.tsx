import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { Ban } from "lucide-react";
import { PageHeader } from "../components/admin/PageHeader";
import { ConfirmDialog } from "../components/admin/ConfirmDialog";
import { AgentGuideDownload } from "../components/admin/AgentGuideDownload";
import { RevealDialog } from "../components/admin/RevealDialog";
import { EmptyState, ErrorState, NeedApiKey } from "../components/admin/states";
import { ThaiTime } from "../components/admin/status";
import { UrlFilter } from "../components/admin/UrlControls";
import { useToast } from "../components/admin/toast";
import { Badge, Button, Card, CardHeader, Field, Input, Select, Skeleton } from "../components/ui";
import { ApiError } from "../lib/api";
import { can } from "../lib/admin/permissions";
import { useCurrentRole } from "../lib/admin/role";
import { useAgents, useApiKeys, useConsumers, useCreateApiKey, useHasAccess, useRevokeApiKey } from "../lib/queries";
import type { ApiKeyDto, CreatedApiKeyDto } from "../lib/types";

type KeyFilter = "active" | "revoked" | "all";
const FILTERS: KeyFilter[] = ["active", "revoked"];

/**
 * API keys (สเปก §6.5): รายการไม่มี key จริง (เก็บเฉพาะ hash) — key แสดงครั้งเดียวตอนสร้าง
 * การเพิกถอนต้องยืนยันก่อน
 */
export function ApiKeysPage() {
  const { t } = useTranslation();
  const hasKey = useHasAccess();
  const role = useCurrentRole();
  const canManage = can(role, "api_key.manage");
  const [params] = useSearchParams();
  const statusParam = params.get("status");
  const filter: KeyFilter = FILTERS.find((f) => f === statusParam) ?? "all";
  const keys = useApiKeys(filter);
  const [revokeTarget, setRevokeTarget] = useState<ApiKeyDto | null>(null);

  return (
    <>
      <PageHeader title={t("page.apiKeys.title")} description={t("page.apiKeys.description")} />
      {!hasKey ? (
        <Card>
          <NeedApiKey />
        </Card>
      ) : (
        <>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
            <Card>
              <div className="border-b border-border px-5 py-3">
                <UrlFilter
                  options={FILTERS.map((f) => ({ value: f, label: t(`page.apiKeys.filter.${f}`) }))}
                  label={t("page.apiKeys.filter.label")}
                />
              </div>
              {keys.isPending ? (
                <div className="flex flex-col gap-2 p-5">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <Skeleton key={i} className="h-10 w-full" />
                  ))}
                </div>
              ) : keys.isError ? (
                <ErrorState error={keys.error} onRetry={() => void keys.refetch()} />
              ) : keys.data.length === 0 ? (
                <EmptyState title={t("page.apiKeys.empty")} />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-surface-2 text-left text-xs text-muted">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">{t("page.apiKeys.columns.name")}</th>
                        <th className="px-4 py-2.5 font-medium">{t("page.apiKeys.columns.role")}</th>
                        <th className="px-4 py-2.5 font-medium">{t("page.apiKeys.columns.bound")}</th>
                        <th className="px-4 py-2.5 font-medium">{t("page.apiKeys.columns.lastUsed")}</th>
                        <th className="px-4 py-2.5 font-medium">{t("page.apiKeys.columns.state")}</th>
                        <th className="px-4 py-2.5">
                          <span className="sr-only">{t("action.revoke")}</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {keys.data.map((k) => (
                        <tr key={k.id} className="hover:bg-surface-2">
                          <td className="px-4 py-3">
                            <span className="font-medium">{k.name}</span>
                            <span className="ml-2 font-mono text-xs text-muted">#{k.id}</span>
                          </td>
                          <td className="px-4 py-3">{t(`page.apiKeys.roles.${k.role}`)}</td>
                          <td className="px-4 py-3 font-mono text-xs">
                            {k.agent_code ?? (k.consumer_id !== null ? `consumer #${k.consumer_id}` : t("common.dash"))}
                          </td>
                          <td className="px-4 py-3">{k.last_used_at ? <ThaiTime iso={k.last_used_at} mode="relative" /> : t("page.apiKeys.neverUsed")}</td>
                          <td className="px-4 py-3">
                            <Badge tone={k.revoked_at ? "muted" : "success"}>{k.revoked_at ? t("page.apiKeys.revoked") : t("page.apiKeys.active")}</Badge>
                          </td>
                          <td className="px-4 py-3">
                            {!k.revoked_at && (
                              <div className="flex justify-end gap-2">
                                {(k.role === "ingest" || k.role === "consumer") && (
                                  <AgentGuideDownload
                                    compact
                                    role={k.role}
                                    keyName={k.name}
                                    agentCode={k.agent_code}
                                    slug={k.agent_code ?? `key-${k.id}`}
                                  />
                                )}
                                <Button
                                  variant="secondary"
                                  className="h-8 px-3 text-xs"
                                  disabled={!canManage}
                                  onClick={() => setRevokeTarget(k)}
                                >
                                  <Ban className="size-3.5" aria-hidden />
                                  {t("action.revoke")}
                                </Button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="border-t border-border px-4 py-2 text-xs text-muted">{t("common.count", { count: keys.data.length })}</p>
                </div>
              )}
            </Card>

            <CreateKeyCard disabled={!canManage} />
          </div>

          <RevokeDialog target={revokeTarget} onClose={() => setRevokeTarget(null)} />
        </>
      )}
    </>
  );
}

function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

function CreateKeyCard({ disabled }: { disabled: boolean }) {
  const { t } = useTranslation();
  const toast = useToast();
  const create = useCreateApiKey();
  const agents = useAgents();
  const consumers = useConsumers();
  const [name, setName] = useState("");
  const [role, setRole] = useState<"ingest" | "consumer">("ingest");
  const [agentCode, setAgentCode] = useState("");
  const [consumerId, setConsumerId] = useState("");
  const [revealed, setRevealed] = useState<{ key: CreatedApiKeyDto; agentCode: string | null } | null>(null);

  const valid =
    name.trim().length > 0 && (role === "ingest" ? agentCode.length > 0 : Number(consumerId) > 0);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    const body =
      role === "ingest"
        ? { name: name.trim(), role: "ingest" as const, agent_code: agentCode }
        : { name: name.trim(), role: "consumer" as const, consumer_id: Number(consumerId) };
    create.mutate(body, {
      onSuccess: (res) => {
        setRevealed({ key: res, agentCode: role === "ingest" ? agentCode : null });
        setName("");
      },
      onError: (err) => toast.error(errorText(err, t("common.unknownError"))),
    });
  };

  return (
    <Card>
      <CardHeader title={t("page.apiKeys.createTitle")} />
      <form onSubmit={submit} className="flex flex-col gap-4 p-5">
        <Field label={t("page.apiKeys.fields.name")} htmlFor="key-name">
          <Input id="key-name" value={name} onChange={(e) => setName(e.target.value)} disabled={disabled} />
        </Field>
        <Field label={t("page.apiKeys.fields.role")} htmlFor="key-role">
          <Select id="key-role" value={role} onChange={(e) => setRole(e.target.value as "ingest" | "consumer")} disabled={disabled}>
            <option value="ingest">{t("page.apiKeys.roles.ingest")}</option>
            <option value="consumer">{t("page.apiKeys.roles.consumer")}</option>
          </Select>
        </Field>
        {role === "ingest" ? (
          <Field label={t("page.apiKeys.fields.agentCode")} htmlFor="key-agent" error={agents.isError ? t("common.unknownError") : undefined}>
            <Select id="key-agent" value={agentCode} onChange={(e) => setAgentCode(e.target.value)} disabled={disabled || agents.isPending}>
              <option value="">{t("page.apiKeys.pickAgent")}</option>
              {(agents.data ?? []).map((a) => (
                <option key={a.id} value={a.code}>
                  {a.name} ({a.code})
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <Field label={t("page.apiKeys.fields.consumerId")} htmlFor="key-consumer">
            <Select id="key-consumer" value={consumerId} onChange={(e) => setConsumerId(e.target.value)} disabled={disabled || consumers.isPending}>
              <option value="">{t("page.apiKeys.pickConsumer")}</option>
              {(consumers.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} (#{c.id})
                </option>
              ))}
            </Select>
          </Field>
        )}
        <div>
          <Button type="submit" variant="primary" loading={create.isPending} disabled={disabled || !valid}>
            {t("action.create")}
          </Button>
        </div>
      </form>

      {revealed && (
        <RevealDialog
          title={t("page.apiKeys.reveal.title")}
          value={revealed.key.api_key}
          warning={t("page.apiKeys.reveal.warning")}
          meta={`${revealed.key.name} · #${revealed.key.id}`}
          extra={
            <AgentGuideDownload
              role={revealed.key.role}
              keyName={revealed.key.name}
              agentCode={revealed.agentCode}
              apiKey={revealed.key.api_key}
              slug={revealed.agentCode ?? `key-${revealed.key.id}`}
            />
          }
          onClose={() => setRevealed(null)}
        />
      )}
    </Card>
  );
}

function RevokeDialog({ target, onClose }: { target: ApiKeyDto | null; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const revoke = useRevokeApiKey();
  if (!target) return null;

  return (
    <ConfirmDialog
      open
      title={t("page.apiKeys.revokeTitle")}
      body={`${target.name} (#${target.id}). ${t("page.apiKeys.revokeWarning")}`}
      confirmLabel={t("action.revoke")}
      danger
      loading={revoke.isPending}
      onConfirm={() =>
        revoke.mutate(target.id, {
          onSuccess: () => {
            toast.success(t("page.apiKeys.revokedToast"));
            onClose();
          },
          onError: (err) => {
            toast.error(errorText(err, t("common.unknownError")));
            onClose();
          },
        })
      }
      onCancel={onClose}
    />
  );
}
