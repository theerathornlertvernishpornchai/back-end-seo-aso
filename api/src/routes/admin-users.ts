import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma, writeAudit } from "../db.js";
import { actorOf, requireAdmin } from "../auth.js";
import { conflict, forbidden, notFound, unprocessable } from "../lib/errors.js";
import { hashPassword, validatePasswordPolicy } from "../lib/adminAuth.js";
import { iso, parse } from "../lib/validate.js";

const idParam = z.object({ id: z.coerce.number().int().positive() });

const ROLES = ["owner", "admin", "editor", "viewer"] as const;

const createBody = z.object({
  name: z.string().trim().min(1).max(191),
  email: z.string().trim().toLowerCase().email().max(191),
  role: z.enum(ROLES),
  password: z.string().max(200),
});

const patchBody = z
  .object({
    name: z.string().trim().min(1).max(191).optional(),
    role: z.enum(ROLES).optional(),
    disabled: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "nothing to update" });

const resetBody = z.object({ password: z.string().max(200) });

function parseId(params: unknown): number {
  return parse(idParam, params).id;
}

function publicUser(u: {
  id: number;
  name: string;
  email: string;
  role: string;
  disabledAt: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date;
  passwordHash: string | null;
}) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    disabled: u.disabledAt !== null,
    has_password: u.passwordHash !== null,
    last_login_at: iso(u.lastLoginAt),
    created_at: iso(u.createdAt),
  };
}

export function registerAdminUserRoutes(app: FastifyInstance) {
  const adminOnly = { preHandler: requireAdmin("admin") };
  const owner = { preHandler: requireAdmin("owner") };

  // admin เห็นรายชื่อได้ (ดูอย่างเดียว) — การแก้ไขเป็นของ owner เท่านั้น
  app.get("/v1/admin/users", adminOnly, async () => {
    const rows = await prisma.admin.findMany({ orderBy: { id: "asc" } });
    return rows.map(publicUser);
  });

  app.post("/v1/admin/users", owner, async (request, reply) => {
    const body = parse(createBody, request.body);
    const policyError = validatePasswordPolicy(body.password);
    if (policyError) throw unprocessable(policyError);

    const exists = await prisma.admin.findUnique({ where: { email: body.email } });
    if (exists) throw conflict("duplicate_email", "อีเมลนี้มีบัญชีอยู่แล้ว");

    const passwordHash = await hashPassword(body.password);
    const user = await prisma.$transaction(async (tx) => {
      const u = await tx.admin.create({
        data: { name: body.name, email: body.email, role: body.role, passwordHash },
      });
      await writeAudit(tx, {
        ...actorOf(request),
        action: "admin_user.create",
        entityType: "admin",
        entityId: u.id,
        detail: { role: body.role, email: body.email },
      });
      return u;
    });
    return reply.code(201).send(publicUser(user));
  });

  app.patch<{ Params: { id: string } }>("/v1/admin/users/:id", owner, async (request) => {
    const id = parseId(request.params);
    const body = parse(patchBody, request.body);
    const auth = request.auth!;
    const isSelf = auth.adminId === id;

    if (isSelf && (body.role !== undefined || body.disabled === true)) {
      throw forbidden("ไม่สามารถเปลี่ยนบทบาทหรือปิดบัญชีของตัวเองได้");
    }

    return prisma.$transaction(async (tx) => {
      const target = await tx.admin.findUnique({ where: { id } });
      if (!target) throw notFound("user");

      const losesOwner =
        target.role === "owner" &&
        target.disabledAt === null &&
        ((body.role !== undefined && body.role !== "owner") || body.disabled === true);
      if (losesOwner) {
        const otherOwners = await tx.admin.count({
          where: { role: "owner", disabledAt: null, id: { not: id } },
        });
        if (otherOwners === 0) throw conflict("last_owner", "ต้องเหลือ owner อย่างน้อย 1 คนที่ใช้งานได้");
      }

      const data: Prisma.AdminUpdateInput = {};
      if (body.name !== undefined) data.name = body.name;
      if (body.role !== undefined) data.role = body.role;
      if (body.disabled !== undefined) data.disabledAt = body.disabled ? new Date() : null;

      const updated = await tx.admin.update({ where: { id }, data });
      if (body.disabled === true) {
        await tx.adminSession.updateMany({ where: { adminId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      await writeAudit(tx, {
        ...actorOf(request),
        action: "admin_user.update",
        entityType: "admin",
        entityId: id,
        detail: {
          ...(body.role !== undefined ? { role: { from: target.role, to: body.role } } : {}),
          ...(body.disabled !== undefined ? { disabled: body.disabled } : {}),
          ...(body.name !== undefined ? { name_changed: true } : {}),
        },
      });
      return publicUser(updated);
    });
  });

  app.post<{ Params: { id: string } }>("/v1/admin/users/:id/reset-password", owner, async (request, reply) => {
    const id = parseId(request.params);
    const body = parse(resetBody, request.body);
    const policyError = validatePasswordPolicy(body.password);
    if (policyError) throw unprocessable(policyError);
    if (request.auth!.adminId === id) {
      throw forbidden("ใช้หน้าเปลี่ยนรหัสผ่านของตัวเองแทน");
    }

    const passwordHash = await hashPassword(body.password);
    await prisma.$transaction(async (tx) => {
      const target = await tx.admin.findUnique({ where: { id } });
      if (!target) throw notFound("user");
      await tx.admin.update({ where: { id }, data: { passwordHash } });
      // ออกจากระบบทุกเครื่องของผู้ใช้คนนั้นทันที
      await tx.adminSession.updateMany({ where: { adminId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      await writeAudit(tx, {
        ...actorOf(request),
        action: "admin_user.reset_password",
        entityType: "admin",
        entityId: id,
      });
    });
    return reply.code(204).send();
  });
}
