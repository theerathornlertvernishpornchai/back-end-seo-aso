import { createHash } from "node:crypto";
import type { Readable } from "node:stream";
import ssh2 from "ssh2";
import type { Client as SshClient, SFTPWrapper } from "ssh2";
import { HttpError } from "../errors.js";

// ssh2 เป็น CommonJS: ต้อง default import แล้วแตกตัวแปร (named import ใช้ไม่ได้ใน Node ESM)
const { Client } = ssh2;

/** login ด้วยรหัสผ่านหรือ private key อย่างใดอย่างหนึ่ง */
export type SshAuth = { password: string; privateKey?: never } | { privateKey: string; password?: never };

export type SshTargetConfig = {
  host: string;
  port: number;
  username: string;
  /**
   * fingerprint (SHA256:...) ของ host key ที่ owner ยืนยันแล้ว
   * null = โหมดทดสอบการเชื่อมต่อ: รับ key ที่เจอแล้วคืน fingerprint ให้ owner ตรวจเอง (ห้ามใช้ตอน deploy)
   */
  pinnedFingerprint: string | null;
} & SshAuth;

/** รูปแบบเดียวกับ `ssh-keygen -lf` เพื่อให้ owner เทียบกับที่เซิร์ฟเวอร์ได้ */
export function fingerprintOf(hostKey: Buffer): string {
  return "SHA256:" + createHash("sha256").update(hostKey).digest("base64").replace(/=+$/, "");
}

/** ใส่เครื่องหมายคำพูดเดี่ยวสำหรับ shell ระยะไกล (ค่าที่ส่งมาผ่านการตรวจรูปแบบมาแล้ว นี่คือชั้นป้องกันที่สอง) */
export function shQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

const OUTPUT_CAP = 64 * 1024;

export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
}

export class SshSession {
  constructor(
    private readonly conn: SshClient,
    public readonly fingerprint: string,
  ) {}

  exec(command: string, timeoutMs = 120_000): Promise<ExecResult> {
    return new Promise((resolve, reject) => {
      this.conn.exec(command, (err, stream) => {
        if (err) return reject(new HttpError(502, "ssh_error", `ssh exec failed: ${err.message}`));
        let stdout = "";
        let stderr = "";
        const timer = setTimeout(() => {
          stream.close();
          reject(new HttpError(504, "ssh_timeout", "remote command timed out"));
        }, timeoutMs);
        stream.on("data", (d: Buffer) => {
          if (stdout.length < OUTPUT_CAP) stdout += d.toString("utf8");
        });
        stream.stderr.on("data", (d: Buffer) => {
          if (stderr.length < OUTPUT_CAP) stderr += d.toString("utf8");
        });
        stream.on("close", (code: number | null) => {
          clearTimeout(timer);
          resolve({ code: code ?? -1, stdout, stderr });
        });
      });
    });
  }

  sftp(): Promise<SFTPWrapper> {
    return new Promise((resolve, reject) => {
      this.conn.sftp((err, sftp) => {
        if (err) reject(new HttpError(502, "sftp_error", `sftp failed: ${err.message}`));
        else resolve(sftp);
      });
    });
  }

  close(): void {
    this.conn.end();
  }
}

export function openSsh(cfg: SshTargetConfig): Promise<SshSession> {
  return new Promise((resolve, reject) => {
    const conn = new Client();
    let seen = "";
    let mismatch = false;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      conn.end();
      if (mismatch) {
        reject(
          new HttpError(409, "host_key_changed", "the server host key does not match the confirmed fingerprint", {
            expected: cfg.pinnedFingerprint,
            actual: seen,
          }),
        );
      } else {
        reject(new HttpError(502, "ssh_error", `ssh connection failed: ${err.message}`));
      }
    };

    conn.on("ready", () => {
      if (settled) return;
      settled = true;
      resolve(new SshSession(conn, seen));
    });
    conn.on("error", fail);

    conn.connect({
      host: cfg.host,
      port: cfg.port,
      username: cfg.username,
      ...(cfg.password !== undefined ? { password: cfg.password } : { privateKey: cfg.privateKey }),
      readyTimeout: 20_000,
      keepaliveInterval: 10_000,
      hostVerifier: (key: Buffer) => {
        seen = fingerprintOf(key);
        if (cfg.pinnedFingerprint === null) return true;
        if (seen === cfg.pinnedFingerprint) return true;
        mismatch = true;
        return false;
      },
    } as Parameters<SshClient["connect"]>[0]);
  });
}

// ---------- SFTP helpers ----------

function sftpMkdir(sftp: SFTPWrapper, path: string): Promise<void> {
  return new Promise((resolve, reject) => {
    sftp.mkdir(path, (err) => {
      if (!err) return resolve();
      // มีอยู่แล้วก็ถือว่าสำเร็จ ถ้าเป็นโฟลเดอร์จริง
      sftp.stat(path, (statErr, stats) => {
        if (!statErr && stats.isDirectory()) resolve();
        else reject(new HttpError(502, "sftp_error", `cannot create directory ${path}: ${err.message}`));
      });
    });
  });
}

/** mkdir -p ผ่าน SFTP โดยจำโฟลเดอร์ที่สร้างแล้วไว้ใน cache */
export async function sftpMkdirp(sftp: SFTPWrapper, dir: string, cache: Set<string>): Promise<void> {
  const parts = dir.split("/").filter(Boolean);
  let current = dir.startsWith("/") ? "" : ".";
  for (const part of parts) {
    current = `${current}/${part}`;
    if (cache.has(current)) continue;
    await sftpMkdir(sftp, current);
    cache.add(current);
  }
}

/** เขียนไฟล์ลงเซิร์ฟเวอร์จาก stream และรอจนไฟล์ถูกปิดจริง */
export function sftpPut(sftp: SFTPWrapper, remotePath: string, source: Readable, mode = 0o644): Promise<void> {
  return new Promise((resolve, reject) => {
    const ws = sftp.createWriteStream(remotePath, { mode });
    ws.on("close", () => resolve());
    ws.on("error", (err: Error) => reject(new HttpError(502, "sftp_error", `cannot write ${remotePath}: ${err.message}`)));
    source.on("error", (err) => {
      ws.destroy();
      reject(err);
    });
    source.pipe(ws);
  });
}
