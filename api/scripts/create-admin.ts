/**
 * สร้างหรือตั้งรหัสผ่านให้บัญชีแอดมิน (ใช้ตอนเริ่มต้น เพราะยังไม่มีใครล็อกอินได้เพื่อสร้างคนแรก)
 *
 *   npm run admin:create -- --email owner@example.com --name "เจ้าของ" --role owner
 *
 * รหัสผ่านอ่านจากตัวแปร ADMIN_PASSWORD ถ้ามี ไม่เช่นนั้นจะถามทาง prompt (ไม่แสดงตัวอักษรที่พิมพ์)
 * ถ้าอีเมลมีรหัสผ่านอยู่แล้ว สคริปต์จะไม่เขียนทับ — ให้ owner รีเซ็ตจากหน้าผู้ใช้แทน
 */
import "dotenv/config";
import { parseArgs } from "node:util";
import { createInterface } from "node:readline";
import { prisma, writeAudit } from "../src/db.js";
import { hashPassword, validatePasswordPolicy } from "../src/lib/adminAuth.js";

const ROLES = ["owner", "admin", "editor", "viewer"] as const;
type Role = (typeof ROLES)[number];

const { values } = parseArgs({
  options: {
    name: { type: "string" },
    email: { type: "string" },
    role: { type: "string" },
  },
});

const email = values.email?.trim().toLowerCase();
const name = values.name?.trim();
const role = (values.role ?? "owner") as Role;

if (!email || !name || !ROLES.includes(role)) {
  console.error('usage: npm run admin:create -- --email <email> --name "<name>" --role <owner|admin|editor|viewer>');
  process.exit(1);
}

/** อ่านรหัสโดยไม่แสดงตัวอักษรที่พิมพ์ */
function promptHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const rlAny = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
    const original = rlAny._writeToOutput.bind(rl);
    let muted = false;
    rlAny._writeToOutput = (s: string) => {
      if (!muted) original(s);
    };
    process.stdout.write(question);
    muted = true;
    rl.question("", (answer) => {
      muted = false;
      process.stdout.write("\n");
      rl.close();
      resolve(answer);
    });
  });
}

const password = process.env.ADMIN_PASSWORD ?? (await promptHidden("รหัสผ่าน (อย่างน้อย 12 ตัวอักษร): "));
const policyError = validatePasswordPolicy(password);
if (policyError) {
  console.error(policyError);
  await prisma.$disconnect();
  process.exit(1);
}

const existing = await prisma.admin.findUnique({ where: { email } });
if (existing?.passwordHash) {
  console.error("อีเมลนี้มีรหัสผ่านอยู่แล้ว — ให้ owner รีเซ็ตจากหน้า ผู้ใช้ & บทบาท");
  await prisma.$disconnect();
  process.exit(1);
}

const passwordHash = await hashPassword(password);
const admin = existing
  ? await prisma.admin.update({ where: { id: existing.id }, data: { name, role, passwordHash } })
  : await prisma.admin.create({ data: { name, email, role, passwordHash } });

await writeAudit(prisma, {
  actorKeyId: null,
  actorAdminId: null,
  action: existing ? "admin_user.set_password_cli" : "admin_user.create_cli",
  entityType: "admin",
  entityId: admin.id,
  detail: { role, email },
});

console.log(`admin id=${admin.id} email=${admin.email} role=${admin.role} พร้อมล็อกอินแล้ว`);
await prisma.$disconnect();
