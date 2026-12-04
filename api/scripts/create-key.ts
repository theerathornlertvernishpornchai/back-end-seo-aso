/**
 * สร้างบัญชีแอดมินและ admin API key ตัวแรก (ทำครั้งเดียวตอนเริ่มใช้งาน)
 *
 *   npm run key:create -- --name "Local Admin" --email admin@local.test
 *
 * key จะแสดงครั้งเดียว และเก็บเฉพาะ hash ในฐานข้อมูล
 */
import "dotenv/config";
import { parseArgs } from "node:util";
import { prisma, writeAudit } from "../src/db.js";
import { generateApiKey } from "../src/auth.js";

const { values } = parseArgs({
  options: {
    name: { type: "string" },
    email: { type: "string" },
  },
});

if (!values.name || !values.email) {
  console.error('usage: npm run key:create -- --name "<name>" --email <email>');
  process.exit(1);
}

// key:create ออก key ระดับ owner (เท่ากับพฤติกรรมเดิม) — แอดมินที่สร้างใหม่ได้ role owner
// ส่วนการเปลี่ยน role ของแอดมินที่มีอยู่แล้วทำจากหน้า ผู้ใช้ & บทบาท ไม่ใช่ที่นี่
const admin = await prisma.admin.upsert({
  where: { email: values.email },
  update: { name: values.name },
  create: { name: values.name, email: values.email, role: "owner" },
});

const { plaintext, hash } = generateApiKey();
const key = await prisma.apiKey.create({
  data: { name: `admin:${values.email}`, role: "admin", keyHash: hash, adminId: admin.id },
});
await writeAudit(prisma, {
  actorKeyId: key.id,
  action: "api_key.create",
  entityType: "api_key",
  entityId: key.id,
  detail: { role: "admin", bootstrap: true },
});

console.log(`admin id=${admin.id} key id=${key.id}`);
console.log(`API key (แสดงครั้งเดียว):\n${plaintext}`);
await prisma.$disconnect();
