import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma, writeAudit } from "../db.js";
import { authenticate } from "../auth.js";
import { forbidden, unauthorized, unprocessable, HttpError } from "../lib/errors.js";
import {
  clearLoginFailures,
  clearSessionCookie,
  DUMMY_PASSWORD_HASH,
  hashPassword,
  hashSessionToken,
  isLoginLocked,
  newSessionToken,
  readCookie,
  recordLoginFailure,
  SESSION_COOKIE,
  SESSION_TTL_MS,
  sessionCookie,
  validatePasswordPolicy,
  verifyPassword,
} from "../lib/adminAuth.js";
import type { Env } from "../config.js";

const loginBody = z.object({
  email: z.string().trim().toLowerCase().max(254),
  password: z.string().max(200),
});

const changePasswordBody = z.object({
  current_password: z.string().max(200),
  new_password: z.string().max(200),
});

function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) {
    throw unprocessable(
      "validation failed",
      r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    );
  }
  return r.data;
}

/** ข้อความเดียวสำหรับทุกกรณีที่ login ไม่สำเร็จ (สเปก S1: ไม่บอกว่าอีเมลมีบัญชีหรือไม่) */
const invalidCredentials = () => new HttpError(401, "invalid_credentials", "อีเมลหรือรหัสผ่านไม่ถูกต้อง");

export function registerAuthRoutes(app: FastifyInstance, deps: { env: Env }) {
  const secure = deps.env.NODE_ENV === "production";

  app.post("/v1/auth/login", async (request, reply) => {
    const body = parse(loginBody, request.body);
    const limitKey = `${body.email}|${request.ip}`;
    if (isLoginLocked(limitKey)) {
      throw new HttpError(429, "too_many_attempts", "ผิดหลายครั้งเกินไป รอสักครู่แล้วลองใหม่");
    }

    const admin = await prisma.admin.findUnique({ where: { email: body.email } });
    const passwordOk = await verifyPassword(body.password, admin?.passwordHash ?? DUMMY_PASSWORD_HASH);
    if (!admin || !admin.passwordHash || admin.disabledAt || !passwordOk) {
      recordLoginFailure(limitKey);
      throw invalidCredentials();
    }

    clearLoginFailures(limitKey);
    const { token, tokenHash } = newSessionToken();
    await prisma.$transaction([
      prisma.adminSession.create({
        data: { adminId: admin.id, tokenHash, expiresAt: new Date(Date.now() + SESSION_TTL_MS) },
      }),
      prisma.admin.update({ where: { id: admin.id }, data: { lastLoginAt: new Date() } }),
    ]);

    reply.header("Set-Cookie", sessionCookie(token, secure));
    reply.header("Cache-Control", "no-store");
    return { id: admin.id, name: admin.name, email: admin.email, role: admin.role };
  });

  app.post("/v1/auth/logout", async (request, reply) => {
    const token = readCookie(request.headers.cookie, SESSION_COOKIE);
    if (token) {
      await prisma.adminSession.updateMany({
        where: { tokenHash: hashSessionToken(token), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    reply.header("Set-Cookie", clearSessionCookie(secure));
    return reply.code(204).send();
  });

  // ข้อมูลผู้ใช้ปัจจุบัน — UI ใช้เป็นแหล่งเดียวของ role (สเปก §1 ข้อ 3)
  app.get("/v1/auth/me", async (request) => {
    const auth = await authenticate(request);
    if (auth.role !== "admin") throw forbidden("requires role: admin");
    if (auth.via === "api_key" && auth.adminId === null) {
      return { id: null, name: "API key", email: null, role: auth.adminRole, via: auth.via };
    }
    const admin = await prisma.admin.findUnique({ where: { id: auth.adminId! } });
    if (!admin) throw unauthorized();
    return { id: admin.id, name: admin.name, email: admin.email, role: admin.role, via: auth.via };
  });

  // เปลี่ยนรหัสของตัวเอง (ต้องใช้ session ไม่ใช่ API key) และออกจากระบบทุกเครื่องอื่น
  app.post("/v1/auth/change-password", async (request, reply) => {
    const auth = await authenticate(request);
    if (auth.via !== "session" || auth.adminId === null) throw forbidden("requires a signed-in admin session");
    const body = parse(changePasswordBody, request.body);
    const policyError = validatePasswordPolicy(body.new_password);
    if (policyError) throw unprocessable(policyError);

    const admin = await prisma.admin.findUnique({ where: { id: auth.adminId } });
    if (!admin || !(await verifyPassword(body.current_password, admin.passwordHash))) {
      throw new HttpError(401, "invalid_credentials", "รหัสผ่านปัจจุบันไม่ถูกต้อง");
    }

    const currentToken = readCookie(request.headers.cookie, SESSION_COOKIE);
    const currentHash = currentToken ? hashSessionToken(currentToken) : null;
    const passwordHash = await hashPassword(body.new_password);
    await prisma.$transaction(async (tx) => {
      await tx.admin.update({ where: { id: admin.id }, data: { passwordHash } });
      await tx.adminSession.updateMany({
        where: { adminId: admin.id, revokedAt: null, ...(currentHash ? { tokenHash: { not: currentHash } } : {}) },
        data: { revokedAt: new Date() },
      });
      await writeAudit(tx, {
        actorKeyId: null,
        actorAdminId: admin.id,
        action: "admin_user.change_password",
        entityType: "admin",
        entityId: admin.id,
      });
    });
    return reply.code(204).send();
  });
}
