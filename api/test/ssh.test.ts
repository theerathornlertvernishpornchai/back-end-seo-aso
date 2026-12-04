/* eslint-disable @typescript-eslint/no-explicit-any */
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { timingSafeEqual } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, statSync, writeSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import ssh2 from "ssh2";
import { fingerprintOf, openSsh, sftpMkdirp, sftpPut } from "../src/lib/deploy/ssh.js";
import { runHelper } from "../src/lib/deploy/service.js";
import { HttpError } from "../src/lib/errors.js";

const { Server, utils } = ssh2;
const STATUS = utils.sftp.STATUS_CODE;
const SERVER_PASSWORD = "correct-horse-battery";

/** เซิร์ฟเวอร์ SSH ปลอมในเครื่อง: รับ key เดียว บันทึกคำสั่งที่ exec และเขียนไฟล์ SFTP ลงโฟลเดอร์ชั่วคราว */
describe("ssh client against a local fake server", () => {
  const hostKey = utils.generateKeyPairSync("ed25519");
  const clientKey = utils.generateKeyPairSync("ed25519");
  const allowed = utils.parseKey(clientKey.public) as any;
  const hostFingerprint = fingerprintOf((utils.parseKey(hostKey.public) as any).getPublicSSH());

  const commands: string[] = [];
  let root = "";
  let server: InstanceType<typeof Server>;
  let port = 0;

  before(async () => {
    root = await mkdtemp(join(tmpdir(), "fake-ssh-"));
    server = new Server({ hostKeys: [hostKey.private] }, (client: any) => {
      // ไคลเอนต์ที่ปฏิเสธ host key จะตัดการเชื่อมต่อกลางทาง ฝั่ง server เห็นเป็น error ที่คาดไว้
      client.on("error", () => undefined);
      client.on("authentication", (ctx: any) => {
        if (ctx.method === "password") {
          if (ctx.username === "deploy" && ctx.password === SERVER_PASSWORD) ctx.accept();
          else ctx.reject();
          return;
        }
        const ok =
          ctx.method === "publickey" &&
          ctx.key.algo === allowed.type &&
          ctx.key.data.length === allowed.getPublicSSH().length &&
          timingSafeEqual(ctx.key.data, allowed.getPublicSSH()) &&
          (!ctx.signature || allowed.verify(ctx.blob, ctx.signature, ctx.hashAlgo) === true);
        if (ok) ctx.accept();
        else ctx.reject();
      });
      client.on("ready", () => {
        client.on("session", (accept: any) => {
          const session = accept();
          session.on("exec", (acceptExec: any, _reject: any, info: any) => {
            commands.push(info.command);
            const stream = acceptExec();
            if (info.command.includes("'fail'")) {
              stream.stderr.write("boom\n");
              stream.exit(3);
            } else {
              stream.write("site-deploy 1\n");
              stream.exit(0);
            }
            stream.end();
          });
          session.on("sftp", (acceptSftp: any) => {
            const sftp = acceptSftp();
            const fds = new Map<number, number>();
            let next = 1;
            const real = (p: string) => join(root, p);
            sftp.on("MKDIR", (id: number, path: string) => {
              try {
                mkdirSync(real(path));
                sftp.status(id, STATUS.OK);
              } catch {
                sftp.status(id, STATUS.FAILURE);
              }
            });
            const stat = (id: number, path: string) => {
              try {
                const s = statSync(real(path));
                sftp.attrs(id, { mode: s.mode, size: s.size, uid: 0, gid: 0, atime: 0, mtime: 0 });
              } catch {
                sftp.status(id, STATUS.NO_SUCH_FILE);
              }
            };
            sftp.on("STAT", stat);
            sftp.on("LSTAT", stat);
            sftp.on("OPEN", (id: number, path: string) => {
              const fd = openSync(real(path), "w");
              const handle = Buffer.alloc(4);
              handle.writeUInt32BE(next, 0);
              fds.set(next++, fd);
              sftp.handle(id, handle);
            });
            sftp.on("WRITE", (id: number, handle: Buffer, offset: number, data: Buffer) => {
              writeSync(fds.get(handle.readUInt32BE(0))!, data, 0, data.length, offset);
              sftp.status(id, STATUS.OK);
            });
            sftp.on("CLOSE", (id: number, handle: Buffer) => {
              const key = handle.readUInt32BE(0);
              closeSync(fds.get(key)!);
              fds.delete(key);
              sftp.status(id, STATUS.OK);
            });
          });
        });
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    port = (server.address() as AddressInfo).port;
  });

  after(async () => {
    server.close();
    await rm(root, { recursive: true, force: true });
  });

  const cfg = (pinned: string | null, privateKey = clientKey.private) => ({
    host: "127.0.0.1",
    port,
    username: "deploy",
    privateKey,
    pinnedFingerprint: pinned,
  });

  const pwCfg = (pinned: string | null, password = SERVER_PASSWORD) => ({
    host: "127.0.0.1",
    port,
    username: "deploy",
    password,
    pinnedFingerprint: pinned,
  });

  test("password login connects when the password is correct", async () => {
    const s = await openSsh(pwCfg(hostFingerprint));
    try {
      const res = await s.exec("true");
      assert.equal(res.code, 0);
    } finally {
      s.close();
    }
  });

  test("password login is rejected when the password is wrong", async () => {
    await assert.rejects(openSsh(pwCfg(hostFingerprint, "wrong-password-value")), (err: unknown) => err instanceof HttpError && err.code === "ssh_error");
  });

  test("probe mode connects and reports the host fingerprint", async () => {
    const s = await openSsh(cfg(null));
    try {
      assert.equal(s.fingerprint, hostFingerprint);
    } finally {
      s.close();
    }
  });

  test("connects when the pinned fingerprint matches", async () => {
    const s = await openSsh(cfg(hostFingerprint));
    s.close();
  });

  test("refuses a host whose key differs from the pinned fingerprint", async () => {
    await assert.rejects(
      openSsh(cfg("SHA256:" + "A".repeat(43))),
      (err: unknown) => err instanceof HttpError && err.code === "host_key_changed",
    );
  });

  test("rejects a client key the server does not know", async () => {
    const other = utils.generateKeyPairSync("ed25519");
    await assert.rejects(openSsh(cfg(hostFingerprint, other.private)), (err: unknown) => err instanceof HttpError && err.code === "ssh_error");
  });

  test("runHelper builds a quoted sudo command and returns exit code and output", async () => {
    const s = await openSsh(cfg(hostFingerprint));
    try {
      const ok = await runHelper(s, ["activate", "static", "demo", "20261204010203", "demo.example.com", "-"]);
      assert.equal(ok.code, 0);
      assert.equal(ok.stdout.trim(), "site-deploy 1");
      assert.equal(
        commands.at(-1),
        "sudo -n /usr/local/bin/site-deploy 'activate' 'static' 'demo' '20261204010203' 'demo.example.com' '-'",
      );

      const failed = await runHelper(s, ["fail"]);
      assert.equal(failed.code, 3);
      assert.equal(failed.stderr.trim(), "boom");
    } finally {
      s.close();
    }
  });

  test("uploads nested files through SFTP, creating directories", async () => {
    const s = await openSsh(cfg(hostFingerprint));
    try {
      const sftp = await s.sftp();
      const made = new Set<string>();
      const base = "/var/www/sites/demo/releases/20261204010203";
      // โครงสร้างโฟลเดอร์ของ fake server ต้องมีรากอยู่ก่อน (เซิร์ฟเวอร์จริงมี /var/www/sites จาก bootstrap)
      mkdirSync(join(root, "var/www/sites"), { recursive: true });
      await sftpMkdirp(sftp, "/var/www/sites/demo", made).catch(() => undefined);

      await sftpMkdirp(sftp, `${base}/assets/img`, made);
      await sftpPut(sftp, `${base}/index.html`, Readable.from([Buffer.from("<h1>hello</h1>")]));
      await sftpPut(sftp, `${base}/assets/img/logo.bin`, Readable.from([Buffer.alloc(300_000, 7)]));
      sftp.end();

      assert.equal(readFileSync(join(root, base, "index.html"), "utf8"), "<h1>hello</h1>");
      const big = readFileSync(join(root, base, "assets/img/logo.bin"));
      assert.equal(big.length, 300_000);
      assert.ok(big.every((b) => b === 7));
    } finally {
      s.close();
    }
  });

  test("mkdirp accepts directories that already exist", async () => {
    const s = await openSsh(cfg(hostFingerprint));
    try {
      const sftp = await s.sftp();
      await sftpMkdirp(sftp, "/var/www/sites/demo/releases", new Set());
      sftp.end();
    } finally {
      s.close();
    }
  });
});
