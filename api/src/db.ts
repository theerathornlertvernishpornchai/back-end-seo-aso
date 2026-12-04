import { PrismaClient, type Prisma } from "@prisma/client";

export const prisma = new PrismaClient();

export type Tx = Prisma.TransactionClient;

export async function writeAudit(
  db: Pick<PrismaClient, "auditLog"> | Tx,
  params: {
    actorKeyId: number | null;
    actorAdminId?: number | null;
    action: string;
    entityType: string;
    entityId: number;
    detail?: Prisma.InputJsonValue;
  },
): Promise<void> {
  await db.auditLog.create({
    data: {
      actorKeyId: params.actorKeyId,
      actorAdminId: params.actorAdminId ?? null,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      detail: params.detail ?? undefined,
    },
  });
}
