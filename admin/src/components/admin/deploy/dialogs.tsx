import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { Badge, Button, Dialog, Field, Input, Select } from "../../ui";
import { useToast } from "../toast";
import { ApiError } from "../../../lib/api";
import type { DeleteSiteResultDto, DeployConfigDto, DeployKind, DeploySiteDto, DeployTargetDto, ProbeDto } from "../../../lib/deploy";
import { toAsciiDomain } from "../../../lib/domain";
import {
  useCreateDeploySite,
  useCreateDeployTarget,
  useDeleteSite,
  useDeployZones,
  useDomainCheck,
  usePatchDeployTarget,
  useScanDeployTarget,
  useSiteStatus,
  useTestDeployTarget,
} from "../../../lib/queries";
import { SiteStateBadge } from "./health";

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

const TARGET_NAME_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;
const SITE_NAME_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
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
  const [password, setPassword] = useState("");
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
    password: password.length < 12 || password.length > 256,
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
        ssh_password: password,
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
        <Field label={t("page.deploy.target.fields.password")} htmlFor="t-password" hint={t("page.deploy.target.hints.password")} error={touched && errors.password ? t("page.deploy.target.errors.password") : undefined}>
          <Input
            id="t-password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            spellCheck={false}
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

/** รายการโดเมนบน nginx ของเซิร์ฟเวอร์: แยกว่าอันไหนระบบนี้จัดการ และอันไหนเป็นของเดิมที่ห้ามทับ */
export function ServerScanDialog({ target, onClose }: { target: DeployTargetDto; onClose: () => void }) {
  const { t } = useTranslation();
  const scan = useScanDeployTarget();
  const { mutate } = scan;
  useEffect(() => {
    mutate(target.id);
  }, [mutate, target.id]);

  const rows = scan.data?.entries ?? [];
  return (
    <Dialog
      open
      onClose={onClose}
      width="max-w-2xl"
      title={t("page.deploy.scan.title", { name: target.name })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.close")}
          </Button>
          <Button variant="primary" onClick={() => mutate(target.id)} loading={scan.isPending}>
            {t("page.deploy.scan.rescan")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted">{t("page.deploy.scan.intro")}</p>
        {scan.isError && (
          <p role="alert" className="rounded-md border border-danger p-3 text-sm text-danger">
            {t("page.deploy.scan.failed", { message: messageOf(scan.error, t("common.unknownError")) })}
          </p>
        )}
        {scan.data && (
          <p className="text-xs text-muted">
            {t("page.deploy.scan.count", { count: scan.data.count })} · {t("page.deploy.scan.scannedAt", { time: new Date(scan.data.scanned_at).toLocaleTimeString() })}
          </p>
        )}
        {scan.isSuccess && rows.length === 0 && <p className="text-sm text-muted">{t("page.deploy.scan.empty")}</p>}
        {rows.length > 0 && (
          <div className="overflow-x-auto rounded-md border border-line">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface text-xs text-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">{t("page.deploy.scan.columns.domain")}</th>
                  <th className="px-3 py-2 font-medium">{t("page.deploy.scan.columns.file")}</th>
                  <th className="px-3 py-2 font-medium">{t("page.deploy.scan.columns.kind")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.domain}|${r.file}`} className="border-t border-line">
                    <td className="px-3 py-2 font-mono text-xs">{r.domain}</td>
                    <td className="px-3 py-2 font-mono text-xs text-muted">{r.file}</td>
                    <td className="px-3 py-2">
                      {r.kind === "managed" ? (
                        <Badge tone="success">{t("page.deploy.scan.kind.managed")}</Badge>
                      ) : (
                        <Badge tone="warning">{t("page.deploy.scan.kind.external")}</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Dialog>
  );
}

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
  // รองรับโดเมนภาษาไทย (IDN): เก็บรูปที่แสดง และแปลงเป็น Punycode ก่อนส่ง API
  const displayDomain = cf ? (zone ? (label.trim() ? `${label.trim()}.${zone.name}` : zone.name) : "") : domainText.trim();
  const asciiDomain = displayDomain ? toAsciiDomain(displayDomain) : null;

  const errors = {
    name: !SITE_NAME_RE.test(name.trim()),
    label: cf && !!zone && label.trim() !== "" && !asciiDomain,
    domain: !cf && displayDomain !== "" && !asciiDomain,
    noIp: cf && !!zone && !target.public_ip,
  };
  // ตรวจโดเมนกับระบบ (ใครใช้อยู่ / DNS ใน Cloudflare) เมื่อโดเมนครบรูปแบบและหยุดพิมพ์แล้ว
  const domainReady = !!asciiDomain && (cf ? !!zone && !errors.label : !errors.domain);
  const debouncedDomain = useDebounced(asciiDomain ?? "", 400);
  const settled = debouncedDomain === (asciiDomain ?? "");
  const check = useDomainCheck({
    domain: debouncedDomain,
    zoneId: cf && zone ? zone.id : undefined,
    targetId: target.id,
    enabled: domainReady && settled,
  });
  const checking = domainReady && (!settled || check.isFetching);
  const usedBy = domainReady && settled ? (check.data?.used_by ?? null) : null;
  const dnsConflict = domainReady && settled && !!check.data?.dns?.conflict;
  const onServer = domainReady && settled ? (check.data?.on_server ?? null) : null;
  const serverClash = !!onServer && onServer.checked && onServer.conflicts.length > 0;
  const serverUnknown = !!onServer && !onServer.checked;
  const usedStatus = useSiteStatus(usedBy?.id, false);
  // ยืนยัน "แทนที่" ผูกกับไซต์ที่ถูกใช้โดเมนอยู่ตอนนี้ — ถ้าโดเมนเปลี่ยนไปเป็นของไซต์อื่น ต้องยืนยันใหม่
  const [confirmedReplaceId, setConfirmedReplaceId] = useState<number | null>(null);
  const replace = !!usedBy && confirmedReplaceId === usedBy.id;

  // nginx ของเซิร์ฟเวอร์ชนหรือตรวจไม่ได้ → ไม่ให้สร้าง (ตรงกับฝั่ง API ที่ fail closed)
  const blocked = checking || dnsConflict || serverClash || serverUnknown || (!!usedBy && !replace);
  const valid = !Object.values(errors).some(Boolean);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!valid || blocked) return;
    setServerError(null);
    create.mutate(
      {
        target_id: target.id,
        name: name.trim(),
        kind,
        ...(asciiDomain ? { domain: asciiDomain } : {}),
        ...(cf && zone ? { zone_id: zone.id } : {}),
        ...(replace ? { replace_existing: true } : {}),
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
            domain_in_use_on_server: t("page.deploy.site.errors.domainOnServer"),
            server_scan_failed: t("page.deploy.site.errors.scanFailed"),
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
          <Button
            variant={replace ? "danger" : "primary"}
            type="submit"
            form="create-site"
            loading={create.isPending}
            disabled={blocked}
          >
            {replace ? t("page.deploy.site.replaceAndCreate") : t("action.create")}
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
              <div className="text-sm">
                <p>
                  {t("page.deploy.site.preview")}: <strong>{displayDomain}</strong>
                </p>
                {asciiDomain && asciiDomain !== displayDomain.toLowerCase() && (
                  <p className="font-mono text-xs text-muted">{asciiDomain}</p>
                )}
              </div>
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
            <Input id="s-domain" value={domainText} onChange={(e) => setDomainText(e.target.value)} autoComplete="off" placeholder="app.example.com หรือโดเมนไทย" />
          </Field>
        )}

        {checking && <p className="text-xs text-muted">{t("page.deploy.site.checkingDomain")}</p>}

        {dnsConflict && (
          <p role="alert" className="rounded-md border border-danger p-3 text-sm text-danger">
            {t("page.deploy.site.dnsConflict", {
              records: check.data?.dns?.records.map((r) => `${r.type} ${r.content}`).join(", ") ?? "",
            })}
          </p>
        )}

        {serverClash && onServer?.checked && (
          <p role="alert" className="rounded-md border border-danger p-3 text-sm text-danger">
            {t("page.deploy.site.onServerConflict", {
              domain: displayDomain,
              files: onServer.conflicts.map((c) => c.file.split("/").pop()).join(", "),
            })}
          </p>
        )}

        {serverUnknown && onServer && !onServer.checked && (
          <p role="alert" className="rounded-md border border-danger p-3 text-sm text-danger">
            {t("page.deploy.site.onServerUnknown", { message: onServer.error })}
          </p>
        )}

        {usedBy && (
          <div role="alert" className="flex flex-col gap-3 rounded-md border border-warning p-3 text-sm">
            <p className="flex items-start gap-2 font-medium">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
              {t("page.deploy.site.domainInUse", { domain: displayDomain, name: usedBy.name, target: usedBy.target_name })}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-muted">{t("page.deploy.site.currentStatus")}</span>
              <SiteStateBadge state={usedStatus.data?.state} statusCode={usedStatus.data?.http?.status_code} pending={usedStatus.isPending} />
            </div>
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1 size-4 accent-[var(--danger)]"
                checked={replace}
                onChange={(e) => setConfirmedReplaceId(e.target.checked ? usedBy.id : null)}
              />
              <span>{t("page.deploy.site.replaceConfirm", { name: usedBy.name })}</span>
            </label>
            <p className="text-xs text-muted">{t("page.deploy.site.replaceNote")}</p>
          </div>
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

// ---------- ลบไซต์ (ย้อนกลับไม่ได้) ----------

function warningText(t: ReturnType<typeof useTranslation>["t"], raw: string): string {
  const code = raw.split(":")[0] ?? raw;
  switch (code) {
    case "server_cleanup_failed":
      return t("page.deploy.delete.warnings.server_cleanup_failed");
    case "server_cleanup_skipped":
      return t("page.deploy.delete.warnings.server_cleanup_skipped");
    case "dns_skipped_no_token":
      return t("page.deploy.delete.warnings.dns_skipped_no_token");
    case "dns_changed_left_as_is":
      return t("page.deploy.delete.warnings.dns_changed_left_as_is");
    case "dns_record_already_gone":
      return t("page.deploy.delete.warnings.dns_record_already_gone");
    case "dns_delete_failed":
      return t("page.deploy.delete.warnings.dns_delete_failed");
    default:
      return raw;
  }
}

export function DeleteSiteDialog({ site, onClose }: { site: DeploySiteDto; onClose: () => void }) {
  const { t } = useTranslation();
  const del = useDeleteSite();
  const status = useSiteStatus(site.id, false);
  const [typed, setTyped] = useState("");
  const [deleteDns, setDeleteDns] = useState(site.dns_managed);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [result, setResult] = useState<DeleteSiteResultDto | null>(null);

  const canForce = error instanceof ApiError && !!(error.details as { can_force?: boolean } | undefined)?.can_force;
  const matches = typed.trim() === site.name;

  const run = (force: boolean) => {
    setError(null);
    del.mutate(
      { id: site.id, confirm: site.name, deleteDns, force },
      {
        onSuccess: setResult,
        onError: (err) => setError(err instanceof Error ? err : new Error(String(err))),
      },
    );
  };

  if (result) {
    return (
      <Dialog
        open
        onClose={onClose}
        title={t("page.deploy.delete.doneTitle", { name: site.name })}
        footer={
          <Button variant="primary" onClick={onClose}>
            {t("common.close")}
          </Button>
        }
      >
        <div className="flex flex-col gap-3 text-sm">
          <p className="flex items-center gap-2 text-success">
            <CircleCheck className="size-4" aria-hidden />
            {t("page.deploy.delete.done")}
          </p>
          {result.warnings.length > 0 && (
            <div className="flex flex-col gap-2 rounded-md border border-warning p-3">
              <p className="font-medium">{t("page.deploy.delete.warningsTitle")}</p>
              <ul className="list-disc pl-5">
                {result.warnings.map((w) => (
                  <li key={w}>{warningText(t, w)}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      onClose={onClose}
      width="max-w-lg"
      title={t("page.deploy.delete.title", { name: site.name })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={del.isPending}>
            {t("common.cancel")}
          </Button>
          <Button variant="danger" onClick={() => run(false)} disabled={!matches} loading={del.isPending}>
            {t("page.deploy.delete.confirm")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 text-sm">
        {site.domain && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{site.domain}</span>
            <SiteStateBadge state={status.data?.state} statusCode={status.data?.http?.status_code} pending={status.isPending} />
          </div>
        )}
        {status.data?.state === "online" && (
          <p className="rounded-md bg-surface-2 px-3 py-2">{t("page.deploy.delete.liveWarning")}</p>
        )}

        <div>
          <p className="mb-1 font-medium">{t("page.deploy.delete.willRemove")}</p>
          <ul className="list-disc pl-5 text-muted">
            <li>{t("page.deploy.delete.item.files", { target: site.target_name })}</li>
            <li>{t("page.deploy.delete.item.config")}</li>
            {site.kind === "nextjs" && <li>{t("page.deploy.delete.item.service")}</li>}
            <li>{t("page.deploy.delete.item.history")}</li>
          </ul>
          <p className="mt-2 font-medium text-danger">{t("page.deploy.delete.irreversible")}</p>
        </div>

        {site.dns_managed && (
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-1 size-4" checked={deleteDns} onChange={(e) => setDeleteDns(e.target.checked)} />
            <span>{t("page.deploy.delete.dns", { domain: site.domain ?? "" })}</span>
          </label>
        )}

        <Field label={t("page.deploy.delete.typeToConfirm", { name: site.name })} htmlFor="delete-confirm">
          <Input id="delete-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} />
        </Field>

        {error && (
          <div role="alert" className="flex flex-col gap-2 text-danger">
            <p className="break-words">{messageOf(error, t("common.unknownError"))}</p>
            {canForce && (
              <div className="flex flex-col gap-2 rounded-md border border-border p-3 text-text">
                <p>{t("page.deploy.delete.forceHint")}</p>
                <Button variant="danger" className="self-start" onClick={() => run(true)} disabled={!matches} loading={del.isPending}>
                  {t("page.deploy.delete.force")}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
