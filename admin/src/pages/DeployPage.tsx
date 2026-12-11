import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ExternalLink, Plus, Power, PowerOff, Rocket, RotateCcw, Search, ServerCog, ShieldCheck, Trash2 } from "lucide-react";
import { PageHeader } from "../components/admin/PageHeader";
import { ConfirmDialog } from "../components/admin/ConfirmDialog";
import { useToast } from "../components/admin/toast";
import { ThaiTime } from "../components/admin/status";
import { EmptyState, ErrorState, NeedApiKey } from "../components/admin/states";
import { DropZone } from "../components/admin/deploy/DropZone";
import { AddTargetDialog, CreateSiteDialog, DeleteSiteDialog, ServerScanDialog, VerifyTargetDialog } from "../components/admin/deploy/dialogs";
import { SiteHealthPanel, SiteStatusCell } from "../components/admin/deploy/health";
import { Badge, Button, Card, CardHeader, Dialog, Field, Select, Skeleton, cx } from "../components/ui";
import { can } from "../lib/admin/permissions";
import { useCurrentRole } from "../lib/admin/role";
import { ApiError } from "../lib/api";
import { releaseToDate, uploadDeployZip, type DeploymentDto, type DeployStatus, type DeploySiteDto } from "../lib/deploy";
import { formatBytes } from "../lib/format";
import {
  useDeployConfig,
  useDeployment,
  useDeployments,
  useDeploySites,
  useDeployTargets,
  useHasAccess,
  usePatchDeployTarget,
  useRollbackSite,
} from "../lib/queries";

/** เก็บ release ที่ย้อนกลับได้ไว้กี่ตัว — ต้องตรงกับ KEEP_RELEASES ใน deploy/target/site-deploy.sh */
const ROLLBACK_WINDOW = 5;

const STATUS_TONE: Record<DeployStatus, "success" | "danger" | "info"> = {
  succeeded: "success",
  failed: "danger",
  running: "info",
};

function StatusBadge({ status }: { status: DeployStatus }) {
  const { t } = useTranslation();
  return <Badge tone={STATUS_TONE[status]}>{t(`page.deploy.status.${status}`)}</Badge>;
}

function messageOf(err: unknown, fallback: string): string {
  return err instanceof ApiError && err.status !== 500 ? err.message : fallback;
}

export function DeployPage() {
  const { t } = useTranslation();
  const toast = useToast();
  const qc = useQueryClient();
  const hasAccess = useHasAccess();
  const role = useCurrentRole();
  const canDeploy = can(role, "deploy.run");
  const canManageTargets = can(role, "deploy.target");

  const config = useDeployConfig();
  const targets = useDeployTargets();
  const patchTarget = usePatchDeployTarget();
  const rollback = useRollbackSite();

  const [targetId, setTargetId] = useState<number | null>(null);
  const [siteId, setSiteId] = useState<number | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [sitePanel, setSitePanel] = useState<"deploy" | "history">("deploy");
  const [file, setFile] = useState<File | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [logId, setLogId] = useState<number | null>(null);
  const [rollbackRelease, setRollbackRelease] = useState<string | null>(null);
  const [addingTarget, setAddingTarget] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [creatingSite, setCreatingSite] = useState(false);
  const [deleting, setDeleting] = useState<DeploySiteDto | null>(null);

  const target = targets.data?.find((x) => x.id === targetId) ?? targets.data?.find((x) => !x.disabled) ?? targets.data?.[0];
  const sites = useDeploySites(target?.id);
  const site: DeploySiteDto | undefined = sites.data?.find((s) => s.id === siteId);
  const deployments = useDeployments(expandedId === siteId ? site?.id : undefined);

  const toggleSite = (id: number) => {
    if (expandedId === id) {
      setExpandedId(null);
      return;
    }
    if (siteId !== id) {
      setFile(null);
      setActiveId(null);
      setSitePanel("deploy");
    }
    setSiteId(id);
    setExpandedId(id);
  };
  const active = useDeployment(activeId ?? undefined);

  // งานจบ (สำเร็จ/ล้มเหลว) → รีเฟรชรายการและแจ้งผลครั้งเดียว
  const lastStatus = useRef<{ id: number; status: DeployStatus } | null>(null);
  useEffect(() => {
    const d = active.data;
    if (!d) return;
    const prev = lastStatus.current;
    lastStatus.current = { id: d.id, status: d.status };
    if (prev && prev.id === d.id && prev.status === "running" && d.status !== "running") {
      void qc.invalidateQueries({ queryKey: ["deploy-sites"] });
      void qc.invalidateQueries({ queryKey: ["deployments"] });
      void qc.invalidateQueries({ queryKey: ["deploy-site-status"] });
      if (d.status === "succeeded") toast.success(t("page.deploy.done"));
      else toast.error(t("page.deploy.failed"));
    }
  }, [active.data, qc, t, toast]);

  const secretMissing = config.data ? !config.data.secret_key_configured : false;
  const blockReason = !target
    ? null
    : target.disabled
      ? t("page.deploy.block.disabled")
      : !target.verified
        ? t("page.deploy.block.unverified")
        : secretMissing
          ? t("page.deploy.notConfigured")
          : !canDeploy
            ? t("action.requireRole", { role: "admin" })
            : !site
              ? t("page.deploy.block.noSite")
              : null;
  const busy = progress !== null || active.data?.status === "running";
  const maxBytes = config.data?.max_upload_bytes ?? 100 * 1024 * 1024;

  const startUpload = () => {
    if (!site || !file) return;
    setConfirming(false);
    setProgress(0);
    uploadDeployZip(site.id, file, setProgress)
      .then((res) => {
        setActiveId(res.deployment_id);
        setFile(null);
        void qc.invalidateQueries({ queryKey: ["deployments"] });
      })
      .catch((err: unknown) => {
        toast.error(err instanceof ApiError ? uploadError(err, t) : t("common.unknownError"));
      })
      .finally(() => setProgress(null));
  };

  // release ที่ย้อนกลับได้: ที่สำเร็จแล้ว ไม่ซ้ำ ล่าสุด N ตัว ไม่รวมตัวที่ใช้อยู่
  const rollbackable = new Set<string>();
  for (const d of deployments.data ?? []) {
    if (d.status !== "succeeded" || rollbackable.size >= ROLLBACK_WINDOW + 1) continue;
    rollbackable.add(d.release);
  }
  const canRollback = (d: DeploymentDto) =>
    canDeploy && d.status === "succeeded" && !!site && d.release !== site.current_release && [...rollbackable].slice(0, ROLLBACK_WINDOW + 1).includes(d.release);

  return (
    <>
      <PageHeader title={t("page.deploy.title")} description={t("page.deploy.description")} />

      {!hasAccess ? (
        <Card>
          <NeedApiKey />
        </Card>
      ) : (
        <div className="flex flex-col gap-6">
          {secretMissing && (
            <Card className="border-warning p-4 text-sm" as="div">
              <p role="alert">{t("page.deploy.notConfigured")}</p>
            </Card>
          )}

          {/* 1. เลือกเซิร์ฟเวอร์ */}
          <Card>
            <CardHeader
              title={t("page.deploy.steps.target")}
              actions={
                canManageTargets ? (
                  <Button variant="secondary" onClick={() => setAddingTarget(true)}>
                    <Plus className="size-4" aria-hidden />
                    {t("page.deploy.target.add")}
                  </Button>
                ) : undefined
              }
            />
            <div className="p-5">
              {targets.isPending ? (
                <Skeleton className="h-10 w-full" />
              ) : targets.isError ? (
                <ErrorState error={targets.error} onRetry={() => void targets.refetch()} />
              ) : !target ? (
                <EmptyState
                  icon={ServerCog}
                  title={t("page.deploy.target.none")}
                  description={canManageTargets ? t("page.deploy.target.noneOwner") : t("page.deploy.target.noneAdmin")}
                />
              ) : (
                <div className="flex flex-col gap-3">
                  <Field label={t("page.deploy.target.label")} htmlFor="deploy-target">
                    <Select
                      id="deploy-target"
                      value={target.id}
                      onChange={(e) => {
                        setTargetId(Number(e.target.value));
                        setSiteId(null);
                        setExpandedId(null);
                        setSitePanel("deploy");
                        setActiveId(null);
                        setFile(null);
                      }}
                    >
                      {targets.data.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name} ({x.host}){x.disabled ? ` — ${t("page.deploy.target.disabled")}` : ""}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    {target.verified ? (
                      <Badge tone="success" icon={<ShieldCheck className="size-3" aria-hidden />}>
                        {t("page.deploy.target.verified")}
                      </Badge>
                    ) : (
                      <Badge tone="warning">{t("page.deploy.target.unverified")}</Badge>
                    )}
                    {target.disabled && <Badge tone="muted">{t("page.deploy.target.disabled")}</Badge>}
                    <span className="font-mono text-xs text-muted">
                      {target.ssh_user}@{target.host}:{target.ssh_port}
                    </span>
                    <span className="text-xs text-muted">{t("page.deploy.target.sites", { count: target.sites_count })}</span>
                  </div>
                  {target.verified && (
                    <div className="flex flex-wrap gap-2">
                      <Button variant="secondary" className="h-8 px-3 text-xs" onClick={() => setScanning(true)}>
                        <Search className="size-3.5" aria-hidden />
                        {t("page.deploy.scan.button")}
                      </Button>
                    </div>
                  )}
                  {canManageTargets ? (
                    <div className="flex flex-wrap gap-2">
                      <Button variant={target.verified ? "secondary" : "primary"} className="h-8 px-3 text-xs" onClick={() => setVerifying(true)}>
                        <ShieldCheck className="size-3.5" aria-hidden />
                        {target.verified ? t("page.deploy.target.test") : t("page.deploy.target.verify")}
                      </Button>
                      <Button
                        variant="secondary"
                        className="h-8 px-3 text-xs"
                        loading={patchTarget.isPending}
                        onClick={() =>
                          patchTarget.mutate(
                            { id: target.id, disabled: !target.disabled },
                            { onError: (err) => toast.error(messageOf(err, t("common.unknownError"))) },
                          )
                        }
                      >
                        {target.disabled ? <Power className="size-3.5" aria-hidden /> : <PowerOff className="size-3.5" aria-hidden />}
                        {target.disabled ? t("page.deploy.target.enable") : t("page.deploy.target.disable")}
                      </Button>
                    </div>
                  ) : (
                    !target.verified && <p className="text-xs text-muted">{t("page.deploy.target.askOwnerVerify")}</p>
                  )}
                </div>
              )}
            </div>
          </Card>

          {/* 2. ตารางไซต์ → เลือกแถว → แท็บ Deploy/ประวัติ */}
          {target && (
            <Card>
              <CardHeader
                title={t("page.deploy.steps.site")}
                description={sites.data && sites.data.length > 0 ? t("page.deploy.site.tableHint") : undefined}
                actions={
                  canDeploy && !target.disabled ? (
                    <Button variant="secondary" onClick={() => setCreatingSite(true)}>
                      <Plus className="size-4" aria-hidden />
                      {t("page.deploy.site.create")}
                    </Button>
                  ) : undefined
                }
              />
              {sites.isPending ? (
                <div className="p-5">
                  <Skeleton className="h-10 w-full" />
                </div>
              ) : sites.isError ? (
                <div className="p-5">
                  <ErrorState error={sites.error} onRetry={() => void sites.refetch()} />
                </div>
              ) : !sites.data?.length ? (
                <div className="p-5">
                  <EmptyState icon={Rocket} title={t("page.deploy.site.none")} description={t("page.deploy.site.noneHint")} />
                </div>
              ) : (
                <div className="divide-y divide-border" aria-label={t("page.deploy.site.tableAria")}>
                  {sites.data.map((s) => {
                    const open = expandedId === s.id;
                    const isActive = site?.id === s.id;
                    return (
                      <div key={s.id} className={cx(open && "bg-primary/5")}>
                        <div className="flex flex-wrap items-center gap-3 px-5 py-3">
                          <button
                            type="button"
                            className="flex min-w-0 flex-1 items-start gap-3 text-left hover:opacity-90"
                            aria-expanded={open}
                            aria-label={open ? t("page.deploy.site.collapse", { site: s.name }) : t("page.deploy.site.expand", { site: s.name })}
                            onClick={() => toggleSite(s.id)}
                          >
                            <ChevronDown
                              className={cx("mt-0.5 size-4 shrink-0 text-muted transition-transform", open ? "rotate-0" : "-rotate-90")}
                              aria-hidden
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block font-medium">{s.name}</span>
                              <span className="block text-xs text-muted">{t(`page.deploy.kind.${s.kind}`)}</span>
                            </span>
                            <span className="hidden min-w-0 flex-[1.2] text-sm sm:block">
                              {s.url ? (
                                <a
                                  href={s.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-primary hover:underline"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <span className="truncate">{s.domain}</span>
                                  <ExternalLink className="size-3 shrink-0" aria-hidden />
                                </a>
                              ) : (
                                <span className="text-muted">{t("common.dash")}</span>
                              )}
                            </span>
                            <span className="hidden shrink-0 sm:inline-flex">
                              <SiteStatusCell site={s} />
                            </span>
                            <span className="hidden shrink-0 text-sm md:block">
                              {s.current_release ? <ReleaseLabel release={s.current_release} /> : <span className="text-muted">{t("page.deploy.site.neverDeployed")}</span>}
                            </span>
                          </button>
                          {canDeploy && (
                            <Button
                              variant="secondary"
                              className="h-8 shrink-0 px-3 text-xs text-danger"
                              aria-label={`${t("page.deploy.delete.action")} ${s.name}`}
                              onClick={() => setDeleting(s)}
                            >
                              <Trash2 className="size-3.5" aria-hidden />
                              {t("page.deploy.delete.action")}
                            </Button>
                          )}
                        </div>

                        {open && isActive && site && (
                          <div className="flex flex-col gap-4 border-t border-border px-5 py-4">
                            <div className="flex flex-wrap gap-3 text-sm sm:hidden">
                              {s.url ? (
                                <a href={s.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                                  {s.domain}
                                  <ExternalLink className="size-3" aria-hidden />
                                </a>
                              ) : null}
                              <SiteStatusCell site={s} />
                              {s.port !== null && (
                                <span className="font-mono text-xs text-muted">
                                  {t("page.deploy.site.fields.port")}: {s.port}
                                </span>
                              )}
                            </div>
                            {s.port !== null && (
                              <p className="hidden font-mono text-xs text-muted sm:block">
                                {t("page.deploy.site.fields.port")}: {s.port}
                              </p>
                            )}

                            <SiteHealthPanel site={site} />

                            <div className="overflow-x-auto border-b border-border">
                              <div role="tablist" aria-label={t("page.deploy.site.panelTabsAria")} className="flex gap-1">
                                {(["deploy", "history"] as const).map((k) => (
                                  <button
                                    key={k}
                                    role="tab"
                                    type="button"
                                    aria-selected={sitePanel === k}
                                    onClick={() => setSitePanel(k)}
                                    className={cx(
                                      "-mb-px border-b-2 px-3 py-2 text-sm font-medium",
                                      sitePanel === k ? "border-primary text-primary" : "border-transparent text-muted hover:text-text",
                                    )}
                                  >
                                    {t(`page.deploy.site.panelTab.${k}`)}
                                  </button>
                                ))}
                              </div>
                            </div>

                            {sitePanel === "deploy" ? (
                              <div className="flex flex-col gap-3 rounded-md border border-border p-4" role="tabpanel">
                                <div>
                                  <h3 className="text-sm font-medium">{t("page.deploy.site.uploadTitle")}</h3>
                                  <p className="mt-1 text-xs text-muted">{t("page.deploy.site.uploadHint", { site: site.name })}</p>
                                  <p className="mt-1 text-xs text-muted">{t(`page.deploy.kindHint.${site.kind}`)}</p>
                                </div>
                                {blockReason && (
                                  <p role="status" className="text-sm text-warning">
                                    {blockReason}
                                  </p>
                                )}
                                <DropZone file={file} onFile={setFile} disabled={!!blockReason || busy} maxBytes={maxBytes} />

                                {progress !== null && (
                                  <div aria-live="polite">
                                    <div className="mb-1 flex justify-between text-xs text-muted">
                                      <span>{t("page.deploy.uploading")}</span>
                                      <span>{progress}%</span>
                                    </div>
                                    <div className="h-2 overflow-hidden rounded-full bg-surface-2">
                                      <div className="h-full bg-primary transition-[width]" style={{ width: `${progress}%` }} />
                                    </div>
                                  </div>
                                )}

                                <div className="flex justify-end gap-2">
                                  {file && !busy && (
                                    <Button variant="ghost" onClick={() => setFile(null)}>
                                      {t("common.clear")}
                                    </Button>
                                  )}
                                  <Button variant="primary" disabled={!file || !!blockReason || busy} onClick={() => setConfirming(true)}>
                                    <Rocket className="size-4" aria-hidden />
                                    {site.current_release ? t("page.deploy.deployUpdate") : t("page.deploy.deployFirst")}
                                  </Button>
                                </div>

                                {active.data && (
                                  <div className="rounded-md border border-border">
                                    <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2">
                                      <span className="text-sm font-medium">{t("page.deploy.progress")}</span>
                                      <StatusBadge status={active.data.status} />
                                    </div>
                                    <pre className="max-h-72 overflow-auto px-4 py-3 text-xs leading-5 whitespace-pre-wrap">{active.data.log || t("common.loading")}</pre>
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div role="tabpanel">
                                {deployments.isPending ? (
                                  <Skeleton className="h-10 w-full" />
                                ) : deployments.isError ? (
                                  <ErrorState error={deployments.error} onRetry={() => void deployments.refetch()} />
                                ) : !deployments.data || deployments.data.length === 0 ? (
                                  <EmptyState icon={Rocket} title={t("page.deploy.history.empty")} />
                                ) : (
                                  <div className="overflow-x-auto rounded-md border border-border">
                                    <table className="w-full text-sm">
                                      <thead className="bg-surface-2 text-left text-xs text-muted">
                                        <tr>
                                          <th className="px-4 py-2.5 font-medium">{t("page.deploy.history.time")}</th>
                                          <th className="px-4 py-2.5 font-medium">{t("page.deploy.history.release")}</th>
                                          <th className="px-4 py-2.5 font-medium">{t("page.deploy.history.type")}</th>
                                          <th className="px-4 py-2.5 font-medium">{t("page.deploy.history.status")}</th>
                                          <th className="px-4 py-2.5 font-medium">{t("page.deploy.history.size")}</th>
                                          <th className="px-4 py-2.5 text-right font-medium">
                                            <span className="sr-only">{t("page.deploy.history.actions")}</span>
                                          </th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-border">
                                        {deployments.data.map((d) => (
                                          <tr key={d.id} className="hover:bg-surface-2">
                                            <td className="px-4 py-3">
                                              <ThaiTime iso={d.created_at} />
                                            </td>
                                            <td className="px-4 py-3">
                                              <ReleaseLabel release={d.release} />
                                              {site.current_release === d.release && <Badge tone="info" className="ml-2">{t("page.deploy.history.active")}</Badge>}
                                            </td>
                                            <td className="px-4 py-3">{d.kind === "rollback" ? t("page.deploy.history.rollback") : t("page.deploy.history.deploy")}</td>
                                            <td className="px-4 py-3">
                                              <StatusBadge status={d.status} />
                                            </td>
                                            <td className="px-4 py-3 text-muted">{d.size_bytes > 0 ? `${d.file_count} · ${formatBytes(d.size_bytes)}` : t("common.dash")}</td>
                                            <td className="px-4 py-3">
                                              <div className="flex justify-end gap-2">
                                                <Button variant="secondary" className="h-8 px-3 text-xs" onClick={() => setLogId(d.id)}>
                                                  {t("page.deploy.history.log")}
                                                </Button>
                                                {canRollback(d) && (
                                                  <Button variant="secondary" className="h-8 px-3 text-xs" disabled={busy} onClick={() => setRollbackRelease(d.release)}>
                                                    <RotateCcw className="size-3.5" aria-hidden />
                                                    {t("page.deploy.history.rollbackAction")}
                                                  </Button>
                                                )}
                                              </div>
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                    <p className="border-t border-border px-4 py-2 text-xs text-muted">{t("page.deploy.history.note", { count: ROLLBACK_WINDOW })}</p>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          )}
        </div>
      )}

      {addingTarget && (
        <AddTargetDialog
          onClose={() => setAddingTarget(false)}
          onCreated={(created) => {
            setTargetId(created.id);
            setSiteId(null);
            setVerifying(true);
          }}
        />
      )}
      {verifying && target && <VerifyTargetDialog target={target} onClose={() => setVerifying(false)} />}
      {scanning && target && <ServerScanDialog target={target} onClose={() => setScanning(false)} />}
      {creatingSite && target && (
        <CreateSiteDialog
          target={target}
          config={config.data}
          onClose={() => setCreatingSite(false)}
          onCreated={(created) => {
            setSiteId(created.id);
            setExpandedId(created.id);
            setSitePanel("deploy");
          }}
        />
      )}

      {deleting && (
        <DeleteSiteDialog
          site={deleting}
          onClose={() => {
            if (deleting.id === siteId) setSiteId(null);
            if (deleting.id === expandedId) setExpandedId(null);
            setActiveId(null);
            setDeleting(null);
          }}
        />
      )}

      {confirming && site && target && file && (
        <ConfirmDialog
          open
          title={t("page.deploy.confirm.title")}
          body={
            <>
              <p>{t("page.deploy.confirm.body", { file: file.name, size: formatBytes(file.size), site: site.name, target: target.name })}</p>
              <p className="mt-2">{t("page.deploy.confirm.replace")}</p>
            </>
          }
          confirmLabel={t("page.deploy.deploy")}
          onCancel={() => setConfirming(false)}
          onConfirm={startUpload}
        />
      )}

      {rollbackRelease && site && (
        <ConfirmDialog
          open
          title={t("page.deploy.rollbackConfirm.title")}
          body={<p>{t("page.deploy.rollbackConfirm.body", { site: site.name, release: rollbackRelease })}</p>}
          confirmLabel={t("page.deploy.history.rollbackAction")}
          danger
          loading={rollback.isPending}
          onCancel={() => setRollbackRelease(null)}
          onConfirm={() =>
            rollback.mutate(
              { siteId: site.id, release: rollbackRelease },
              {
                onSuccess: () => {
                  toast.success(t("page.deploy.rolledBack"));
                  setRollbackRelease(null);
                },
                onError: (err) => {
                  toast.error(messageOf(err, t("common.unknownError")));
                  setRollbackRelease(null);
                },
              },
            )
          }
        />
      )}

      {logId !== null && <LogDialog id={logId} onClose={() => setLogId(null)} />}
    </>
  );
}

function ReleaseLabel({ release }: { release: string }) {
  const d = releaseToDate(release);
  return (
    <span className="inline-flex flex-col">
      {d ? <ThaiTime iso={d.toISOString()} /> : null}
      <span className="font-mono text-xs text-muted">{release}</span>
    </span>
  );
}

function LogDialog({ id, onClose }: { id: number; onClose: () => void }) {
  const { t } = useTranslation();
  const q = useDeployment(id);
  return (
    <Dialog open onClose={onClose} width="max-w-3xl" title={t("page.deploy.history.logTitle", { id })} footer={<Button variant="ghost" onClick={onClose}>{t("common.close")}</Button>}>
      {q.isPending ? (
        <Skeleton className="h-32 w-full" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <StatusBadge status={q.data.status} />
            <span className="font-mono text-xs text-muted">{q.data.release}</span>
          </div>
          <pre className="max-h-96 overflow-auto rounded-md bg-surface-2 px-4 py-3 text-xs leading-5 whitespace-pre-wrap">{q.data.log || t("common.dash")}</pre>
        </div>
      )}
    </Dialog>
  );
}

/** แปลรหัสข้อผิดพลาดของการอัปโหลดเป็นข้อความที่ผู้ใช้เข้าใจ (ที่เหลือใช้ข้อความจาก API) */
function uploadError(err: ApiError, t: TFunction): string {
  const byCode: Record<string, string> = {
    deploy_in_progress: t("page.deploy.errors.inProgress"),
    host_not_verified: t("page.deploy.block.unverified"),
    payload_too_large: t("page.deploy.errors.tooLarge"),
    target_disabled: t("page.deploy.block.disabled"),
    deploy_not_configured: t("page.deploy.notConfigured"),
  };
  if (byCode[err.code]) return byCode[err.code]!;
  if (err.status === 413) return t("page.deploy.errors.tooLarge");
  return err.status === 0 || err.status >= 500 ? t("common.unknownError") : err.message;
}
