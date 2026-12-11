import Fastify, { type FastifyInstance } from "fastify";
import { HttpError } from "./lib/errors.js";
import type { Env } from "./config.js";
import type { ImageStorage } from "./lib/images.js";
import { registerIngestRoutes } from "./routes/ingest.js";
import { registerConsumerRoutes } from "./routes/consumer.js";
import { registerAdminRoutes } from "./routes/admin.js";
import { registerAdminReadRoutes } from "./routes/admin-read.js";
import { registerAdminUserRoutes } from "./routes/admin-users.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerDeployRoutes } from "./routes/deploy.js";
import { registerGameRoutes } from "./routes/games.js";
import { registerAdsRoutes } from "./routes/ads.js";
import { LocalGameStorage } from "./lib/games.js";
import { prisma } from "./db.js";

export interface AppDeps {
  env: Env;
  storage: ImageStorage;
  games?: LocalGameStorage;
}

export function buildApp({ env, storage, games = new LocalGameStorage(env.gameStorageDir) }: AppDeps): FastifyInstance {
  const app = Fastify({
    logger: {
      level: env.LOG_LEVEL,
      redact: ["req.headers['x-api-key']", "req.headers.authorization", "req.headers.cookie"],
    },
    bodyLimit: 2 * 1024 * 1024,
  });

  app.setErrorHandler((err, request, reply) => {
    if (err instanceof HttpError) {
      return reply.code(err.statusCode).send({
        error: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      });
    }
    const fastifyErr = err as { statusCode?: number; code?: string; message: string };
    if (fastifyErr.statusCode && fastifyErr.statusCode < 500) {
      return reply.code(fastifyErr.statusCode).send({
        error: fastifyErr.code ?? "bad_request",
        message: fastifyErr.message,
      });
    }
    request.log.error(err);
    return reply.code(500).send({ error: "internal_error", message: "internal server error" });
  });

  app.setNotFoundHandler((_request, reply) => {
    reply.code(404).send({ error: "not_found", message: "route not found" });
  });

  app.get("/health", async (_request, reply) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return { status: "ok", db: "ok" };
    } catch {
      return reply.code(503).send({ status: "degraded", db: "unreachable" });
    }
  });

  registerIngestRoutes(app, { env, storage });
  registerConsumerRoutes(app, { env, storage });
  registerAdminRoutes(app, { env, storage });
  registerAdminReadRoutes(app, { env });
  registerAuthRoutes(app, { env });
  registerAdminUserRoutes(app);
  registerDeployRoutes(app, { env });
  registerGameRoutes(app, { env, games });
  registerAdsRoutes(app, { env, storage });

  return app;
}
