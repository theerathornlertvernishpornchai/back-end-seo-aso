import { randomBytes } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { AdminRole, ApiKeyRole } from "@prisma/client";
import { prisma } from "./db.js";
import { forbidden, unauthorized } from "./lib/errors.js";
import { sha256Hex } from "./lib/text.js";
import { hasAdminRole, hashSessionToken, readCookie, SESSION_COOKIE } from "./lib/adminAuth.js";

export interface AuthContext {
  /** null เมื่อเข้าด้วย session (login) */
  keyId: number | null;
  /** แอดมินที่ผูกอยู่ (ทั้ง session และ key ของแอดมิน) */
  adminId: number | null;
  role: ApiKeyRole;
  /** สิทธิ์แอดมินละเอียด: มีเฉพาะ role = admin; key ที่ไม่ผูกแอดมินถือเป็น owner เพื่อให้ key เดิมทำงานต่อได้ */
  adminRole: AdminRole | null;
  /** มาจากไหน — ใช้แสดงในหน้า "ฉัน" */
  via: "api_key" | "session";
  agentId: number | null;
  agentCode: string | null;
  consumerId: number | null;
}

declare module "fastify" {
  interface FastifyRequest {
    auth?: AuthContext;
  }
}

/** Keys look like `nik_<32 random bytes base64url>`. Only the SHA-256 hash is stored. */
export function generateApiKey(): { plaintext: string; hash: string } {
  const plaintext = `nik_${randomBytes(32).toString("base64url")}`;
  return { plaintext, hash: hashApiKey(plaintext) };
}

export function hashApiKey(plaintext: string): string {
  return sha256Hex(plaintext);
}

/**
 * ยืนยันตัวตนจาก X-API-Key ก่อน; ถ้าไม่มี header ให้ลองอ่าน session cookie ของแอดมิน
 * header ที่มาแต่ใช้ไม่ได้ จะไม่ fallback ไป cookie
 */
export async function authenticate(request: FastifyRequest): Promise<AuthContext> {
  const header = request.headers["x-api-key"];
  const plaintext = Array.isArray(header) ? header[0] : header;
  if (plaintext !== undefined) return authenticateKey(plaintext);

  const sessionToken = readCookie(request.headers.cookie, SESSION_COOKIE);
  if (sessionToken) return authenticateSession(sessionToken);

  throw unauthorized();
}

async function authenticateKey(plaintext: string): Promise<AuthContext> {
  if (!plaintext || plaintext.length > 256) throw unauthorized();

  const key = await prisma.apiKey.findUnique({
    where: { keyHash: hashApiKey(plaintext) },
    include: { agent: true, admin: true },
  });
  if (!key || key.revokedAt) throw unauthorized();
  if (key.admin?.disabledAt) throw unauthorized();

  // best-effort; ไม่ให้การอัปเดตนี้ทำให้ request ล้ม
  prisma.apiKey
    .update({ where: { id: key.id }, data: { lastUsedAt: new Date() } })
    .catch(() => undefined);

  const isAdminKey = key.role === "admin";
  return {
    keyId: key.id,
    adminId: key.adminId,
    role: key.role,
    adminRole: isAdminKey ? (key.admin?.role ?? "owner") : null,
    via: "api_key",
    agentId: key.agentId,
    agentCode: key.agent?.code ?? null,
    consumerId: key.consumerId,
  };
}

async function authenticateSession(token: string): Promise<AuthContext> {
  const session = await prisma.adminSession.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    include: { admin: true },
  });
  if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) throw unauthorized();
  if (session.admin.disabledAt) throw unauthorized();

  return {
    keyId: null,
    adminId: session.admin.id,
    role: "admin",
    adminRole: session.admin.role,
    via: "session",
    agentId: null,
    agentCode: null,
    consumerId: null,
  };
}

/** Fastify preHandler: ต้องเป็น API key หรือ session ที่มี role ตามที่กำหนด */
export function requireRole(...roles: ApiKeyRole[]) {
  return async (request: FastifyRequest, _reply: FastifyReply): Promise<void> => {
    const auth = await authenticate(request);
    if (!roles.includes(auth.role)) {
      throw forbidden(`requires role: ${roles.join(" or ")}`);
    }
    request.auth = auth;
  };
}

/** Fastify preHandler: ต้องเป็นแอดมินที่มีบทบาทระดับ min ขึ้นไป (owner > admin > editor > viewer) */
export function requireAdmin(min: AdminRole) {
  return async (request: FastifyRequest, _reply: FastifyReply): Promise<void> => {
    const auth = await authenticate(request);
    if (auth.role !== "admin" || !hasAdminRole(auth.adminRole, min)) {
      throw forbidden(`requires role: ${min} or higher`);
    }
    request.auth = auth;
  };
}

/** ใช้กับ audit log: ระบุผู้กระทำตาม key หรือ session */
export function actorOf(request: FastifyRequest): { actorKeyId: number | null; actorAdminId: number | null } {
  const auth = request.auth;
  return { actorKeyId: auth?.keyId ?? null, actorAdminId: auth?.adminId ?? null };
}
