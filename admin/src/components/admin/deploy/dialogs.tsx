import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { Badge, Button, Dialog, Field, Input, Select, Textarea } from "../../ui";
import { useToast } from "../toast";
import { ApiError } from "../../../lib/api";
import type { DeployConfigDto, DeployKind, DeploySiteDto, DeployTargetDto, ProbeDto } from "../../../lib/deploy";
import {
  useCreateDeploySite,
  useCreateDeployTarget,
  useDeployZones,
  usePatchDeployTarget,
  useTestDeployTarget,
} from "../../../lib/queries";

const TARGET_NAME_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;
const SITE_NAME_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const LABEL_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const HOST_RE = /^[A-Za-z0-9]([A-Za-z0-9.-]{0,253}[A-Za-z0-9])?$/;

function messageOf(err: unknown, fallback: string): string {
  return err instanceof ApiError && err.status !== 500 ? err.message : fallback;
}

// ---------- เพิ่มเซิร์ฟเวอร์ (owner) ----------

export function AddTargetDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (t: DeployTargetDto) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const create = useCreateDeployTarget();
  const [name, setName] = useState("");
  const [host, setHost] = useState("");
  const [port, setPort] = useState("22");
  const [user, setUser] = useState("deploy");
  const [publicIp, setPublicIp] = useState("");
  const [key, setKey] = useState("");
  const [rangeStart, setRangeStart] = useState("4000");
  const [rangeEnd, setRangeEnd] = useState("4999");
  const [touched, setTouched] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const portNum = Number(port);
  const startNum = Number(rangeStart);
  const endNum = Number(rangeEnd);
  const errors = {
    name: !TARGET_NAME_RE.test(name.trim()),
    host: !HOST_RE.test(host.trim()),
    port: !Number.isInteger(portNum) || portNum < 1 || portNum > 65535,
    key: !/PRIVATE KEY/.test(key) || /PUBLIC KEY/.test(key),
    range:
      !Number.isInteger(startNum) || !Number.isInteger(endNum) || startNum < 1024 || endNum > 65535 || startNum > endNum,
  };
  const valid = !Object.values(errors).some(Boolean);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!valid) return;
    setServerError(null);
    create.mutate(
      {
        name: name.trim(),
        host: host.trim(),
        ssh_port: portNum,
        ssh_user: user.trim() || "deploy",
        ...(publicIp.trim() ? { public_ip: publicIp.trim() } : {}),
        ssh_private_key: key.trim(),
        port_range_start: startNum,
        port_range_end: endNum,
      },
      {
        onSuccess: (dto) => {
          toast.success(t("page.deploy.target.created"));
          onCreated(dto);
          onClose();
        },
        onError: (err) => {
          if (err instanceof ApiError && err.code === "duplicate_name") setServerError(t("page.deploy.target.errors.duplicate"));
          else if (err instanceof ApiError && err.code === "deploy_not_configured") setServerError(t("page.deploy.notConfigured"));
          else setServerError(messageOf(err, t("common.unknownError")));
        },
      },
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      width="max-w-xl"
      title={t("page.deploy.target.addTitle")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" type="submit" form="add-target" loading={create.isPending}>
            {t("action.create")}
          </Button>
        </>
      }
    >
      <form id="add-target" onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-sm text-muted">{t("page.deploy.target.addIntro")}</p>
        <Field label={t("page.deploy.target.fields.name")} htmlFor="t-name" hint={t("page.deploy.target.hints.name")} error={touched && errors.name ? t("page.deploy.target.errors.name") : undefined}>
          <Input id="t-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Field label={t("page.deploy.target.fields.host")} htmlFor="t-host" error={touched && errors.host ? t("page.deploy.target.errors.host") : undefined}>
              <Input id="t-host" value={host} onChange={(e) => setHost(e.target.value)} autoComplete="off" placeholder="203.0.113.10" />
            </Field>
          </div>
          <Field label={t("page.deploy.target.fields.port")} htmlFor="t-port" error={touched && errors.port ? t("page.deploy.target.errors.port") : undefined}>
            <Input id="t-port" inputMode="numeric" value={port} onChange={(e) => setPort(e.target.value)} />
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t("page.deploy.target.fields.user")} htmlFor="t-user">
            <Input id="t-user" value={user} onChange={(e) => setUser(e.target.value)} autoComplete="off" />
          </Field>
          <Field label={t("page.deploy.target.fields.publicIp")} htmlFor="t-ip" hint={t("page.deploy.target.hints.publicIp")}>
            <Input id="t-ip" value={publicIp} onChange={(e) => setPublicIp(e.target.value)} autoComplete="off" />
          </Field>
        </div>
        <Field label={t("page.deploy.target.fields.key")} htmlFor="t-key" hint={t("page.deploy.target.hints.key")} error={touched && errors.key ? t("page.deploy.target.errors.key") : undefined}>
          <Textarea
            id="t-key"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            spellCheck={false}
            autoComplete="off"
            rows={5}
            className="font-mono text-xs"
            placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
          />
        </Field>
        <details className="text-sm">
          <summary className="cursor-pointer text-muted">{t("page.deploy.target.advanced")}</summary>
          <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={t("page.deploy.target.fields.rangeStart")} htmlFor="t-rs" error={touched && errors.range ? t("page.deploy.target.errors.range") : undefined}>
              <Input id="t-rs" inputMode="numeric" value={rangeStart} onChange={(e) => setRangeStart(e.target.value)} />
            </Field>
            <Field label={t("page.deploy.target.fields.rangeEnd")} htmlFor="t-re">
              <Input id="t-re" inputMode="numeric" value={rangeEnd} onChange={(e) => setRangeEnd(e.target.value)} />
            </Field>
          </div>
        </details>
        {serverError && (
          <p role="alert" className="text-sm text-danger">
            {serverError}
          </p>
        )}
      </form>
    </Dialog>
  );
}

// ---------- ทดสอบและยืนยัน host key (owner) ----------

export function VerifyTargetDialog({ target, onClose }: { target: DeployTargetDto; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const test = useTestDeployTarget();
  const patch = usePatchDeployTarget();
  const [result, setResult] = useState<ProbeDto | null>(null);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const started = useRef(false);

  const run = (confirm?: string) => {
    setError(null);
    test.mutate(
      { id: target.id, confirm_fingerprint: confirm },
      {
        onSuccess: (r) => {
          setResult(r);
          if (confirm) toast.success(t("page.deploy.verify.pinned"));
        },
        onError: (err) => setError(err instanceof Error ? err : new Error(String(err))),
      },
    );
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resetPin = () => {
    patch.mutate(
      { id: target.id, reset_fingerprint: true },
      {
        onSuccess: () => {
          setResult(null);
          run();
        },
        onError: (err) => setError(err instanceof Error ? err : new Error(String(err))),
      },
    );
  };

  const hostKeyChanged = error instanceof ApiError && error.code === "host_key_changed";

  return (
    <Dialog
      open
      onClose={onClose}
      width="max-w-xl"
      title={`${t("page.deploy.verify.title")} — ${target.name}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.close")}
          </Button>
          <Button variant="secondary" onClick={() => run()} loading={test.isPending && !result}>
            {t("page.deploy.verify.retest")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 text-sm">
        <p className="text-muted">
          {target.ssh_user}@{target.host}:{target.ssh_port}
        </p>

        {test.isPending && !result && <p className="text-muted">{t("page.deploy.verify.connecting")}</p>}

        {error && (
          <div role="alert" className="flex flex-col gap-2">
            <p className="flex items-start gap-2 text-danger">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              {hostKeyChanged ? t("page.deploy.verify.hostKeyChanged") : messageOf(error, t("common.unknownError"))}
            </p>
            {hostKeyChanged && (
              <Button variant="danger" className="self-start" onClick={resetPin} loading={patch.isPending}>
                {t("page.deploy.verify.resetPin")}
              </Button>
            )}
          </div>
        )}

        {result && (
          <>
            <div>
              <p className="mb-1 font-medium">{t("page.deploy.verify.fingerprint")}</p>
              <code className="block rounded-md bg-surface-2 px-3 py-2 font-mono text-xs break-all">{result.fingerprint}</code>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{t("page.deploy.verify.helper")}</span>
              {result.helper_ok ? (
                <Badge tone="success">{t("page.deploy.verify.helperOk")}</Badge>
              ) : (
                <Badge tone="danger">{t("page.deploy.verify.helperMissing")}</Badge>
              )}
            </div>
            {!result.helper_ok && <p className="text-xs text-muted break-all">{result.helper_output}</p>}

            {result.pinned ? (
              <p className="flex items-center gap-2 text-success">
                <CircleCheck className="size-4" aria-hidden />
                {t("page.deploy.verify.alreadyPinned")}
              </p>
            ) : (
              <div className="flex flex-col gap-2 rounded-md border border-border p-3">
                <p className="text-muted">{t("page.deploy.verify.compare")}</p>
                <Button variant="primary" className="self-start" onClick={() => run(result.fingerprint)} loading={test.isPending}>
                  {t("page.deploy.verify.confirm")}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}

// ---------- สร้างไซต์ ----------

export function CreateSiteDialog({
  target,
  config,
  onClose,
  onCreated,
}: {
  target: DeployTargetDto;
  config: DeployConfigDto | undefined;
  onClose: () => void;
  onCreated: (s: DeploySiteDto) => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const create = useCreateDeploySite();
  const cf = !!config?.cloudflare_configured;
  const zones = useDeployZones(cf);

  const [name, setName] = useState("");
  const [kind, setKind] = useState<DeployKind>("spa");
  const [label, setLabel] = useState("");
  const [zoneId, setZoneId] = useState("");
  const [domainText, setDomainText] = useState("");
  const [touched, setTouched] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const zone = zones.data?.zones.find((z) => z.id === zoneId);
  const domain = cf ? (zone ? (label.trim() ? `${label.trim().toLowerCase()}.${zone.name}` : zone.name) : "") : domainText.trim().toLowerCase();

  const errors = {
    name: !SITE_NAME_RE.test(name.trim()),
    label: cf && !!zone && label.trim() !== "" && !LABEL_RE.test(label.trim().toLowerCase()),
    domain: !cf && domain !== "" && !/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(domain),
    noIp: cf && !!zone && !target.public_ip,
  };
  const valid = !Object.values(errors).some(Boolean);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!valid) return;
    setServerError(null);
    create.mutate(
      {
        target_id: target.id,
        name: name.trim(),
        kind,
        ...(domain ? { domain } : {}),
        ...(cf && zone ? { zone_id: zone.id } : {}),
      },
      {
        onSuccess: (dto) => {
          toast.success(t("page.deploy.site.created"));
          onCreated(dto);
          onClose();
        },
        onError: (err) => {
          const code = err instanceof ApiError ? err.code : "";
          const known: Record<string, string> = {
            duplicate_name: t("page.deploy.site.errors.duplicateName"),
            duplicate_domain: t("page.deploy.site.errors.duplicateDomain"),
            dns_record_exists: t("page.deploy.site.errors.dnsExists"),
            no_free_port: t("page.deploy.site.errors.noPort"),
          };
          setServerError(known[code] ?? messageOf(err, t("common.unknownError")));
        },
      },
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      width="max-w-xl"
      title={`${t("page.deploy.site.createTitle")} — ${target.name}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" type="submit" form="create-site" loading={create.isPending}>
            {t("action.create")}
          </Button>
        </>
      }
    >
      <form id="create-site" onSubmit={submit} className="flex flex-col gap-4">
        <Field label={t("page.deploy.site.fields.name")} htmlFor="s-name" hint={t("page.deploy.site.hints.name")} error={touched && errors.name ? t("page.deploy.site.errors.name") : undefined}>
          <Input id="s-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        </Field>

        <Field label={t("page.deploy.site.fields.kind")} htmlFor="s-kind" hint={t(`page.deploy.kindHint.${kind}`)}>
          <Select id="s-kind" value={kind} onChange={(e) => setKind(e.target.value as DeployKind)}>
            {(["spa", "static", "nextjs"] as DeployKind[]).map((k) => (
              <option key={k} value={k}>
                {t(`page.deploy.kind.${k}`)}
              </option>
            ))}
          </Select>
        </Field>

        {cf ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">{t("page.deploy.site.fields.domain")}</p>
            {zones.isPending ? (
              <p className="text-sm text-muted">{t("page.deploy.site.zonesLoading")}</p>
            ) : zones.isError ? (
              <p role="alert" className="text-sm text-danger">
                {messageOf(zones.error, t("page.deploy.site.zonesError"))}
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
                <div className="sm:col-span-2">
                  <Input
                    aria-label={t("page.deploy.site.fields.subdomain")}
                    placeholder={t("page.deploy.site.subdomainPlaceholder")}
                    value={label}
                    disabled={!zone}
                    onChange={(e) => setLabel(e.target.value)}
                    autoComplete="off"
                  />
                </div>
                <div className="sm:col-span-3">
                  <Select aria-label={t("page.deploy.site.fields.zone")} value={zoneId} onChange={(e) => setZoneId(e.target.value)}>
                    <option value="">{t("page.deploy.site.noDomain")}</option>
                    {zones.data?.zones.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.name}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
            )}
            {zone && (
              <p className="text-sm">
                {t("page.deploy.site.preview")}: <strong className="font-mono">{domain}</strong>
              </p>
            )}
            {zone && !errors.noIp && <p className="text-xs text-muted">{t("page.deploy.site.dnsAuto", { ip: target.public_ip })}</p>}
            {touched && errors.label && <p className="text-xs text-danger">{t("page.deploy.site.errors.label")}</p>}
            {errors.noIp && <p className="text-xs text-danger">{t("page.deploy.site.errors.noIp")}</p>}
          </div>
        ) : (
          <Field
            label={t("page.deploy.site.fields.domain")}
            htmlFor="s-domain"
            hint={t("page.deploy.site.hints.domainManual")}
            error={touched && errors.domain ? t("page.deploy.site.errors.domain") : undefined}
          >
            <Input id="s-domain" value={domainText} onChange={(e) => setDomainText(e.target.value)} autoComplete="off" placeholder="app.example.com" />
          </Field>
        )}

        {kind === "nextjs" && (
          <p className="text-sm text-muted">
            {t("page.deploy.site.portAuto", { start: target.port_range.start, end: target.port_range.end })}
          </p>
        )}

        {serverError && (
          <p role="alert" className="text-sm text-danger">
            {serverError}
          </p>
        )}
      </form>
    </Dialog>
  );
}
