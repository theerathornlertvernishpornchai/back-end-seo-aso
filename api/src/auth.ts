import { randomBytes } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { ApiKeyRole } from "@prisma/client";
import { prisma } from "./db.js";
import { forbidden, unauthorized } from "./lib/errors.js";
import { sha256Hex } from "./lib/text.js";

export interface AuthContext {
  keyId: number;
  role: ApiKeyRole;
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

export async function authenticate(request: FastifyRequest): Promise<AuthContext> {
  const header = request.headers["x-api-key"];
  const plaintext = Array.isArray(header) ? header[0] : header;
  if (!plaintext || plaintext.length > 256) throw unauthorized();

  const key = await prisma.apiKey.findUnique({
    where: { keyHash: hashApiKey(plaintext) },
    include: { agent: true },
  });
  if (!key || key.revokedAt) throw unauthorized();

  // best-effort; ไม่ให้การอัปเดตนี้ทำให้ request ล้ม
  prisma.apiKey
    .update({ where: { id: key.id }, data: { lastUsedAt: new Date() } })
    .catch(() => undefined);

  return {
    keyId: key.id,
    role: key.role,
    agentId: key.agentId,
    agentCode: key.agent?.code ?? null,
    consumerId: key.consumerId,
  };
}

/** Fastify preHandler: ต้องเป็น API key ที่มี role ตามที่กำหนด */
export function requireRole(...roles: ApiKeyRole[]) {
  return async (request: FastifyRequest, _reply: FastifyReply): Promise<void> => {
    const auth = await authenticate(request);
    if (!roles.includes(auth.role)) {
      throw forbidden(`requires role: ${roles.join(" or ")}`);
    }
    request.auth = auth;
  };
}
