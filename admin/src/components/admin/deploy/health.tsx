import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { RefreshCw } from "lucide-react";
import { Badge, Button, Skeleton, type Tone } from "../../ui";
import { ThaiTime } from "../status";
import { useSiteStatus } from "../../../lib/queries";
import type { DeploySiteDto, ServerStatusDto, SiteState, SiteStatusDto } from "../../../lib/deploy";

const STATE_TONE: Record<SiteState, Tone> = {
  online: "success",
  http_error: "danger",
  unreachable: "danger",
  dns_error: "danger",
  blocked: "warning",
  no_domain: "muted",
  never_deployed: "muted",
};

/** ป้ายสถานะ: ข้อความ + สี (ไม่พึ่งสีอย่างเดียว) */
export function SiteStateBadge({ state, statusCode, pending }: { state?: SiteState; statusCode?: number | null; pending?: boolean }) {
  const { t } = useTranslation();
  if (pending || !state) return <Badge tone="neutral">{t("page.deploy.health.checking")}</Badge>;
  const label = t(`page.deploy.health.state.${state}`) + (state === "http_error" && statusCode ? ` (${statusCode})` : "");
  return (
    <Badge tone={STATE_TONE[state]} icon={<span className="size-1.5 rounded-full bg-current" aria-hidden />}>
      {label}
    </Badge>
  );
}

/** ช่องสถานะในตาราง — เรียกเฉพาะ HTTP (ไม่เปิด SSH) */
export function SiteStatusCell({ site }: { site: DeploySiteDto }) {
  const q = useSiteStatus(site.id, false);
  return <SiteStateBadge state={q.data?.state} statusCode={q.data?.http?.status_code} pending={q.isPending} />;
}

function errorText(t: TFunction, code: string): string {
  switch (code) {
    case "ECONNREFUSED":
      return t("page.deploy.health.errors.ECONNREFUSED");
    case "ETIMEDOUT":
      return t("page.deploy.health.errors.ETIMEDOUT");
    case "ECONNRESET":
      return t("page.deploy.health.errors.ECONNRESET");
    case "EHOSTUNREACH":
    case "ENETUNREACH":
      return t("page.deploy.health.errors.EHOSTUNREACH");
    case "tls_certificate":
      return t("page.deploy.health.errors.tls_certificate");
    case "EBLOCKED":
      return t("page.deploy.health.errors.EBLOCKED");
    default:
      return code;
  }
}

/** คำอธิบายสิ่งที่น่าจะผิด จากผลตรวจทั้งสองฝั่ง */
function hints(t: TFunction, site: DeploySiteDto, data: SiteStatusDto): string[] {
  const out: string[] = [];
  const code = data.http?.status_code ?? null;
  if (data.state === "dns_error") out.push(t("page.deploy.health.hints.dns"));
  if (data.state === "blocked") out.push(t("page.deploy.health.hints.blocked"));
  if (code !== null && code >= 520 && code <= 526) out.push(t("page.deploy.health.hints.cloudflare", { code }));
  const s = data.server;
  if (s?.checked && !s.error) {
    if (s.deployed === false) out.push(t("page.deploy.health.hints.notDeployed"));
    if (s.vhost === false && site.domain) out.push(t("page.deploy.health.hints.noVhost"));
    if (site.kind === "nextjs" && s.service && s.service !== "active") out.push(t("page.deploy.health.hints.serviceDown", { state: s.service }));
    if (s.in_sync === false) out.push(t("page.deploy.health.hints.outOfSync"));
  }
  return out;
}

function serverRows(t: TFunction, site: DeploySiteDto, s: ServerStatusDto) {
  const yes = <Badge tone="success">{t("page.deploy.health.yes")}</Badge>;
  const no = <Badge tone="danger">{t("page.deploy.health.no")}</Badge>;
  const rows: { label: string; value: React.ReactNode }[] = [
    { label: t("page.deploy.health.server.release"), value: s.release ? <span className="font-mono text-xs">{s.release}</span> : t("common.dash") },
    { label: t("page.deploy.health.server.inSync"), value: s.in_sync ? yes : no },
    { label: t("page.deploy.health.server.vhost"), value: s.vhost ? yes : site.domain ? no : t("common.dash") },
  ];
  if (site.kind === "nextjs") {
    rows.push({
      label: t("page.deploy.health.server.service"),
      value: <Badge tone={s.service === "active" ? "success" : "danger"}>{s.service ?? t("common.dash")}</Badge>,
    });
  }
  return rows;
}

/** แผงสถานะละเอียดของไซต์ที่เลือก: HTTP จริง + ถามเซิร์ฟเวอร์ปลายทางผ่าน SSH */
export function SiteHealthPanel({ site }: { site: DeploySiteDto }) {
  const { t } = useTranslation();
  const q = useSiteStatus(site.id, true);
  const data = q.data;

  return (
    <section aria-label={t("page.deploy.health.title")} className="rounded-md border border-border">
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-medium">{t("page.deploy.health.title")}</h3>
          <SiteStateBadge state={data?.state} statusCode={data?.http?.status_code} pending={q.isPending} />
        </div>
        <Button
          variant="ghost"
          className="h-8 px-2 text-xs"
          onClick={() => void q.refetch()}
          disabled={q.isFetching}
          aria-label={t("page.deploy.health.refresh")}
        >
          <RefreshCw className={q.isFetching ? "size-3.5 animate-spin" : "size-3.5"} aria-hidden />
          {t("page.deploy.health.refresh")}
        </Button>
      </div>

      <div className="flex flex-col gap-3 px-4 py-3 text-sm">
        {q.isPending && <Skeleton className="h-16 w-full" />}
        {q.isError && (
          <p role="alert" className="text-danger">
            {t("page.deploy.health.failed")}
          </p>
        )}

        {data && (
          <>
            {data.http ? (
              <div className="flex flex-col gap-1">
                <p>
                  {data.http.status_code !== null ? (
                    <>
                      <span className="font-mono">HTTP {data.http.status_code}</span>
                      <span className="text-muted">
                        {" "}
                        · {data.http.latency_ms} ms · {data.http.scheme?.toUpperCase()}
                      </span>
                    </>
                  ) : (
                    <span className="text-danger">{data.http.error ? errorText(t, data.http.error) : t("common.unknownError")}</span>
                  )}
                </p>
                {data.http.scheme === "http" && data.http.https_error && (
                  <p className="text-warning">{t("page.deploy.health.httpsBroken", { error: errorText(t, data.http.https_error) })}</p>
                )}
              </div>
            ) : (
              <p className="text-muted">{data.state === "no_domain" ? t("page.deploy.health.noDomainHint") : t("page.deploy.health.neverDeployedHint")}</p>
            )}

            {data.server && (
              <div className="flex flex-col gap-2 border-t border-border pt-3">
                <p className="text-xs font-medium text-muted">{t("page.deploy.health.server.title")}</p>
                {!data.server.checked ? (
                  <p className="text-muted">{data.server.reason === "target_disabled" ? t("page.deploy.block.disabled") : t("page.deploy.block.unverified")}</p>
                ) : data.server.error ? (
                  <p role="alert" className="text-danger break-words">
                    {t("page.deploy.health.server.error", { error: data.server.error })}
                  </p>
                ) : (
                  <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
                    {serverRows(t, site, data.server).map((r) => (
                      <div key={r.label} className="flex items-center justify-between gap-2">
                        <dt className="text-muted">{r.label}</dt>
                        <dd>{r.value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            )}

            {hints(t, site, data).map((h) => (
              <p key={h} className="rounded-md bg-surface-2 px-3 py-2 text-xs">
                {h}
              </p>
            ))}

            <p className="text-xs text-muted">
              {t("page.deploy.health.checkedAt")}: <ThaiTime iso={data.checked_at} />
            </p>
          </>
        )}
      </div>
    </section>
  );
}
