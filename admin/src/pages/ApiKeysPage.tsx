import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Copy, Check } from "lucide-react";
import { PageHeader } from "../components/admin/PageHeader";
import { ConfirmDialog } from "../components/admin/ConfirmDialog";
import { NeedApiKey, PendingApi } from "../components/admin/states";
import { useToast } from "../components/admin/toast";
import { Button, Card, CardHeader, Dialog, Field, Input, Select } from "../components/ui";
import { ApiError } from "../lib/api";
import { can } from "../lib/admin/permissions";
import { useCurrentRole } from "../lib/admin/role";
import { useCreateApiKey, useHasApiKey, useRevokeApiKey } from "../lib/queries";
import type { CreatedApiKeyDto } from "../lib/types";

/** API keys (สเปก §6.5): key แสดงครั้งเดียว ปิดด้วย Esc/overlay ไม่ได้ จนกว่าจะติ๊กว่าเก็บแล้ว */
export function ApiKeysPage() {
  const { t } = useTranslation();
  const hasKey = useHasApiKey();
  const role = useCurrentRole();
  const canManage = can(role, "api_key.manage");

  return (
    <>
      <PageHeader title={t("page.apiKeys.title")} description={t("page.apiKeys.description")} />
      {!hasKey ? (
        <Card>
          <NeedApiKey />
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <CreateKeyCard disabled={!canManage} />
          <RevokeKeyCard disabled={!canManage} />
        </div>
      )}
      <Card className="mt-6">
        <PendingApi message={t("page.apiKeys.listPending")} />
      </Card>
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
  const [name, setName] = useState("");
  const [role, setRole] = useState<"ingest" | "consumer">("ingest");
  const [agentCode, setAgentCode] = useState("");
  const [consumerId, setConsumerId] = useState("");
  const [revealed, setRevealed] = useState<CreatedApiKeyDto | null>(null);

  const valid =
    name.trim().length > 0 && (role === "ingest" ? agentCode.trim().length > 0 : Number(consumerId) > 0);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    const body =
      role === "ingest"
        ? { name: name.trim(), role: "ingest" as const, agent_code: agentCode.trim() }
        : { name: name.trim(), role: "consumer" as const, consumer_id: Number(consumerId) };
    create.mutate(body, {
      onSuccess: (res) => {
        setRevealed(res);
        setName("");
        setAgentCode("");
        setConsumerId("");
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
          <Field label={t("page.apiKeys.fields.agentCode")} htmlFor="key-agent">
            <Input id="key-agent" value={agentCode} onChange={(e) => setAgentCode(e.target.value)} disabled={disabled} />
          </Field>
        ) : (
          <Field label={t("page.apiKeys.fields.consumerId")} htmlFor="key-consumer">
            <Input
              id="key-consumer"
              inputMode="numeric"
              value={consumerId}
              onChange={(e) => setConsumerId(e.target.value.replace(/\D/g, ""))}
              disabled={disabled}
            />
          </Field>
        )}
        <div>
          <Button type="submit" variant="primary" loading={create.isPending} disabled={disabled || !valid}>
            {t("action.create")}
          </Button>
        </div>
      </form>

      {revealed && <RevealDialog result={revealed} onClose={() => setRevealed(null)} />}
    </Card>
  );
}

/** แสดงค่า key ครั้งเดียว: ไม่เก็บใน store/URL/cache และล้าง state เมื่อปิด */
function RevealDialog({ result, onClose }: { result: CreatedApiKeyDto; onClose: () => void }) {
  const { t } = useTranslation();
  const [ack, setAck] = useState(false);
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(result.api_key);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard ไม่พร้อม (เช่น http ที่ไม่ใช่ localhost) — ผู้ใช้คัดลอกเองได้จากกล่อง
    }
  };

  const done = () => {
    setAck(false);
    onClose();
  };

  return (
    <Dialog
      open
      dismissible={false}
      onClose={() => undefined}
      title={t("page.apiKeys.reveal.title")}
      footer={
        <Button variant="primary" onClick={done} disabled={!ack}>
          {t("page.apiKeys.reveal.done")}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">{t("page.apiKeys.reveal.created", { id: result.id })}</p>
        <div className="flex items-stretch gap-2">
          <code className="flex-1 overflow-x-auto rounded-md bg-surface-2 px-3 py-2.5 font-mono text-xs break-all">{result.api_key}</code>
          <Button variant="secondary" onClick={copy} aria-label={t("common.copy")}>
            {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
            {copied ? t("common.copied") : t("common.copy")}
          </Button>
        </div>
        <p className="rounded-md border border-warning/40 bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] px-3 py-2 text-sm text-warning">
          {t("page.apiKeys.reveal.warning")}
        </p>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={ack} onChange={(e) => setAck(e.target.checked)} />
          {t("page.apiKeys.reveal.acknowledge")}
        </label>
      </div>
    </Dialog>
  );
}

function RevokeKeyCard({ disabled }: { disabled: boolean }) {
  const { t } = useTranslation();
  const toast = useToast();
  const revoke = useRevokeApiKey();
  const [id, setId] = useState("");
  const [confirming, setConfirming] = useState(false);

  const numericId = Number(id);
  const valid = Number.isInteger(numericId) && numericId > 0;

  const doRevoke = () => {
    revoke.mutate(numericId, {
      onSuccess: () => {
        toast.success(t("page.apiKeys.revokeTitle"));
        setId("");
        setConfirming(false);
      },
      onError: (err) => {
        setConfirming(false);
        toast.error(errorText(err, t("common.unknownError")));
      },
    });
  };

  return (
    <Card>
      <CardHeader title={t("page.apiKeys.revokeTitle")} />
      <form
        className="flex flex-col gap-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) setConfirming(true);
        }}
      >
        <Field label={t("page.apiKeys.revokeId")} htmlFor="revoke-id">
          <Input id="revoke-id" inputMode="numeric" value={id} onChange={(e) => setId(e.target.value.replace(/\D/g, ""))} disabled={disabled} />
        </Field>
        <div>
          <Button type="submit" variant="danger" disabled={disabled || !valid}>
            {t("action.revoke")}
          </Button>
        </div>
      </form>
      <ConfirmDialog
        open={confirming}
        title={t("page.apiKeys.revokeTitle")}
        body={`#${id}. ${t("page.apiKeys.revokeWarning")}`}
        confirmLabel={t("action.revoke")}
        danger
        loading={revoke.isPending}
        onConfirm={doRevoke}
        onCancel={() => setConfirming(false)}
      />
    </Card>
  );
}
