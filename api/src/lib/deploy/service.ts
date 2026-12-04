import { rm } from "node:fs/promises";
import { dirname } from "node:path";
import type { DeploySite, DeployTarget, Prisma } from "@prisma/client";
import type { Env } from "../../config.js";
import { prisma, writeAudit } from "../../db.js";
import { HttpError } from "../errors.js";
import { decryptSecret, parseSecretKey } from "../secretbox.js";
import { extractPlanned, listZip } from "./archive.js";
import { openSsh, sftpMkdirp, sftpPut, shQuote, type ExecResult, type SshSession, type SshTargetConfig } from "./ssh.js";
import { planArchive } from "./validate.js";

/** ค่าคงที่ฝั่งเซิร์ฟเวอร์ปลายทาง — ต้องตรงกับ deploy/target/site-deploy.sh */
export const SITES_ROOT = "/var/www/sites";
export const HELPER = "/usr/local/bin/site-deploy";

export interface Actor {
  actorKeyId: number | null;
  actorAdminId: number | null;
}

export type SiteWithTarget = DeploySite & { target: DeployTarget };

// ---------- ล็อกต่อไซต์ (กัน deploy ซ้อนกันในโปรเซสนี้) ----------

const busySites = new Set<number>();

export function tryLockSite(siteId: number): boolean {
  if (busySites.has(siteId)) return false;
  busySites.add(siteId);
  return true;
}

export function unlockSite(siteId: number): void {
  busySites.delete(siteId);
}

// ---------- ช่วยเชื่อมต่อ ----------

export function sshConfigFor(target: DeployTarget, env: Env, mode: "pinned" | "probe"): SshTargetConfig {
  const key = parseSecretKey(env.DEPLOY_SECRET_KEY);
  if (mode === "pinned" && !target.hostFingerprint) {
    throw new HttpError(409, "host_not_verified", "confirm the server host key fingerprint before deploying");
  }
  return {
    host: target.host,
    port: target.sshPort,
    username: target.sshUser,
    privateKey: decryptSecret(target.sshKeyEnc, key),
    pinnedFingerprint: mode === "pinned" ? target.hostFingerprint : null,
  };
}

export function runHelper(session: SshSession, args: string[], timeoutMs = 120_000): Promise<ExecResult> {
  const command = `sudo -n ${HELPER} ${args.map(shQuote).join(" ")}`;
  return session.exec(command, timeoutMs);
}

function helperMessage(res: ExecResult): string {
  return (res.stderr.trim() || res.stdout.trim() || `exit code ${res.code}`).slice(0, 2000);
}

/** ทดสอบการเชื่อมต่อ: คืน fingerprint ที่เจอและผลของ `site-deploy version` */
export async function probeTarget(
  target: DeployTarget,
  env: Env,
): Promise<{ fingerprint: string; helper_ok: boolean; helper_output: string; pinned: boolean }> {
  const pinned = !!target.hostFingerprint;
  const session = await openSsh(sshConfigFor(target, env, pinned ? "pinned" : "probe"));
  try {
    const res = await runHelper(session, ["version"], 30_000);
    return {
      fingerprint: session.fingerprint,
      helper_ok: res.code === 0,
      helper_output: res.code === 0 ? res.stdout.trim() : helperMessage(res),
      pinned,
    };
  } finally {
    session.close();
  }
}

// ---------- บันทึกความคืบหน้า ----------

const LOG_CAP = 50_000;

class DeployLog {
  private text = "";
  constructor(private readonly deploymentId: number) {}

  async add(line: string): Promise<void> {
    const stamp = new Date().toISOString().slice(11, 19);
    this.text += `[${stamp}] ${line}\n`;
    if (this.text.length > LOG_CAP) this.text = this.text.slice(this.text.length - LOG_CAP);
    await prisma.deployment.update({ where: { id: this.deploymentId }, data: { log: this.text } }).catch(() => undefined);
  }

  get value(): string {
    return this.text;
  }
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return "unknown error";
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

// ---------- deploy ----------

export interface RunDeploymentParams {
  env: Env;
  deploymentId: number;
  site: SiteWithTarget;
  zipPath: string;
  release: string;
  actor: Actor;
}

/**
 * รันเบื้องหลังหลังรับไฟล์ครบแล้ว: ตรวจ zip → ส่งไฟล์ผ่าน SFTP → เรียก site-deploy activate
 * ล้มเหลวที่จุดใดก็จบด้วยสถานะ failed และพยายามลบ release ที่อัปโหลดค้าง (เวอร์ชันที่ใช้อยู่ไม่ถูกแตะ)
 */
export async function runDeployment(p: RunDeploymentParams): Promise<void> {
  const { env, deploymentId, site, zipPath, release, actor } = p;
  const log = new DeployLog(deploymentId);
  const releaseDir = `${SITES_ROOT}/${site.name}/releases/${release}`;
  let uploadedAny = false;

  try {
    await log.add(`เริ่ม deploy ไซต์ ${site.name} (${site.kind}) ไปที่ ${site.target.name}`);

    await log.add("ตรวจไฟล์ zip");
    const entries = await listZip(zipPath, env.DEPLOY_MAX_FILES);
    const plan = planArchive(entries, site.kind, {
      maxFiles: env.DEPLOY_MAX_FILES,
      maxUnpackedBytes: env.DEPLOY_MAX_UNPACKED_BYTES,
    });
    await log.add(`พบ ${plan.files.length} ไฟล์ รวม ${formatBytes(plan.totalBytes)}`);
    await prisma.deployment.update({
      where: { id: deploymentId },
      data: { fileCount: plan.files.length, sizeBytes: Math.min(plan.totalBytes, 2_147_483_647) },
    });

    await log.add("เชื่อมต่อเซิร์ฟเวอร์ปลายทาง");
    const session = await openSsh(sshConfigFor(site.target, env, "pinned"));
    try {
      const sftp = await session.sftp();
      const madeDirs = new Set<string>();
      await sftpMkdirp(sftp, releaseDir, madeDirs);
      uploadedAny = true;

      const wanted = new Map(plan.files.map((f) => [f.source, f]));
      let done = 0;
      await extractPlanned(zipPath, wanted, async (file, stream) => {
        const dest = `${releaseDir}/${file.dest}`;
        await sftpMkdirp(sftp, dest.slice(0, dest.lastIndexOf("/")), madeDirs);
        await sftpPut(sftp, dest, stream);
        done++;
        if (done % 200 === 0) await log.add(`อัปโหลดแล้ว ${done}/${plan.files.length} ไฟล์`);
      });
      sftp.end();
      await log.add(`อัปโหลดครบ ${done} ไฟล์`);

      await log.add("เปิดใช้เวอร์ชันใหม่");
      const res = await runHelper(session, [
        "activate",
        site.kind,
        site.name,
        release,
        site.domain ?? "-",
        site.port !== null ? String(site.port) : "-",
      ]);
      if (res.code !== 0) throw new Error(helperMessage(res));
      if (res.stdout.trim()) await log.add(res.stdout.trim());
    } finally {
      session.close();
    }

    await prisma.$transaction([
      prisma.deploySite.update({ where: { id: site.id }, data: { currentRelease: release } }),
      prisma.deployment.update({ where: { id: deploymentId }, data: { status: "succeeded", finishedAt: new Date() } }),
    ]);
    await log.add("เสร็จสมบูรณ์");
    await prisma.deployment.update({ where: { id: deploymentId }, data: { log: log.value } }).catch(() => undefined);
    await writeAudit(prisma, {
      ...actor,
      action: "deploy.run",
      entityType: "deploy_site",
      entityId: site.id,
      detail: { release, status: "succeeded" },
    });
  } catch (err) {
    const message = errorMessage(err);
    await log.add(`ล้มเหลว: ${message}`);
    await prisma.deployment
      .update({ where: { id: deploymentId }, data: { status: "failed", finishedAt: new Date(), log: log.value } })
      .catch(() => undefined);
    await writeAudit(prisma, {
      ...actor,
      action: "deploy.run",
      entityType: "deploy_site",
      entityId: site.id,
      detail: { release, status: "failed", error: message.slice(0, 500) },
    }).catch(() => undefined);
    if (uploadedAny) await discardRelease(site, env, release).catch(() => undefined);
  } finally {
    await rm(dirname(zipPath), { recursive: true, force: true }).catch(() => undefined);
    unlockSite(site.id);
  }
}

async function discardRelease(site: SiteWithTarget, env: Env, release: string): Promise<void> {
  const session = await openSsh(sshConfigFor(site.target, env, "pinned"));
  try {
    await runHelper(session, ["discard", site.name, release], 30_000);
  } finally {
    session.close();
  }
}

// ---------- rollback ----------

export async function rollbackSite(params: {
  env: Env;
  site: SiteWithTarget;
  release: string;
  actor: Actor;
}): Promise<{ deploymentId: number }> {
  const { env, site, release, actor } = params;
  const created = await prisma.deployment.create({
    data: { siteId: site.id, release, kind: "rollback", status: "running", log: "" },
  });
  const log = new DeployLog(created.id);
  try {
    await log.add(`ย้อนไซต์ ${site.name} กลับไป release ${release}`);
    const session = await openSsh(sshConfigFor(site.target, env, "pinned"));
    try {
      const res = await runHelper(session, ["rollback", site.kind, site.name, release]);
      if (res.code !== 0) throw new Error(helperMessage(res));
      if (res.stdout.trim()) await log.add(res.stdout.trim());
    } finally {
      session.close();
    }
    await prisma.$transaction([
      prisma.deploySite.update({ where: { id: site.id }, data: { currentRelease: release } }),
      prisma.deployment.update({ where: { id: created.id }, data: { status: "succeeded", finishedAt: new Date(), log: log.value } }),
    ]);
    await writeAudit(prisma, {
      ...actor,
      action: "deploy.rollback",
      entityType: "deploy_site",
      entityId: site.id,
      detail: { release, status: "succeeded" },
    });
    return { deploymentId: created.id };
  } catch (err) {
    const message = errorMessage(err);
    await log.add(`ล้มเหลว: ${message}`);
    await prisma.deployment
      .update({ where: { id: created.id }, data: { status: "failed", finishedAt: new Date(), log: log.value } })
      .catch(() => undefined);
    await writeAudit(prisma, {
      ...actor,
      action: "deploy.rollback",
      entityType: "deploy_site",
      entityId: site.id,
      detail: { release, status: "failed", error: message.slice(0, 500) } as Prisma.InputJsonValue,
    }).catch(() => undefined);
    throw new HttpError(502, "rollback_failed", message);
  }
}

/** งานที่ค้างเป็น running ตอน API เริ่มใหม่ = ถูกขัดจังหวะ จึงปิดเป็น failed */
export async function markStaleDeployments(): Promise<number> {
  return prisma.$executeRaw`
    UPDATE Deployment
    SET status = 'failed', finishedAt = NOW(3), log = CONCAT(log, 'ถูกยกเลิกเพราะ API ถูกรีสตาร์ทระหว่างทำงาน', CHAR(10))
    WHERE status = 'running'
  `;
}
