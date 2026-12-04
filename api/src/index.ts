import { buildApp } from "./app.js";
import { loadEnv } from "./config.js";
import { LocalImageStorage } from "./lib/images.js";
import { startWebhookDispatcher } from "./lib/webhooks.js";
import { prisma } from "./db.js";
import { markStaleDeployments } from "./lib/deploy/service.js";

const env = loadEnv();
const storage = new LocalImageStorage(env.STORAGE_DIR);
const app = buildApp({ env, storage });

const stopDispatcher = env.WEBHOOK_DISPATCH_ENABLED
  ? startWebhookDispatcher(env.webhookAllowedDomains, env.WEBHOOK_DISPATCH_INTERVAL_MS)
  : () => undefined;

async function shutdown(signal: string) {
  app.log.info({ signal }, "shutting down");
  stopDispatcher();
  await app.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

// ปิดงาน deploy ที่ค้าง running จากรอบก่อน (ตารางอาจยังไม่ถูก migrate จึงไม่ให้ล้มตอนสตาร์ต)
try {
  const stale = await markStaleDeployments();
  if (stale > 0) app.log.warn({ stale }, "marked interrupted deployments as failed");
} catch (err) {
  app.log.warn({ err }, "could not check stale deployments");
}

try {
  await app.listen({ port: env.PORT, host: env.HOST });
} catch (err) {
  app.log.error(err);
  await prisma.$disconnect();
  process.exit(1);
}
