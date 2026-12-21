import Fastify from "fastify";
import helmet from "@fastify/helmet";
import jwt from "@fastify/jwt";
import rateLimit from "@fastify/rate-limit";
import multipart from "@fastify/multipart";
import cors from "@fastify/cors";
import { config } from "./config.js";
import { pool } from "./db.js";
import { registerAuthRoutes } from "./auth.js";
import { registerAdminRoutes } from "./admin.js";
import { registerMessagingRoutes } from "./messaging.js";
import { registerSyncRoutes } from "./sync.js";

const app = Fastify({
  logger: true,
  bodyLimit: 10 * 1024 * 1024,
  trustProxy: config.NODE_ENV === "production"
});

await app.register(helmet);
await app.register(cors, {
  origin: config.CORS_ORIGINS.split(",").map((origin) => origin.trim()).filter(Boolean),
  methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Authorization", "Content-Type"]
});
await app.register(rateLimit, { max: 120, timeWindow: "1 minute" });
await app.register(multipart, { limits: { fileSize: 25 * 1024 * 1024, files: 1, fields: 10 } });
await app.register(jwt, {
  secret: config.ACCESS_TOKEN_SECRET,
  sign: { algorithm: "HS256" }
});

app.get("/health", async () => ({
  status: "ok",
  service: "wisam-institutional-connect-api",
  timestamp: new Date().toISOString()
}));

app.get("/ready", async (_request, reply) => {
  try {
    await pool.query("SELECT 1");
    return { status: "ready", database: "connected" };
  } catch {
    return reply.code(503).send({ status: "not_ready", database: "unavailable" });
  }
});

await registerAuthRoutes(app);
await registerAdminRoutes(app);
await registerMessagingRoutes(app);
await registerSyncRoutes(app);

app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: "NOT_FOUND" }));
app.setErrorHandler((error, _request, reply) => {
  app.log.error(error);
  return reply.code(500).send({
    error: "INTERNAL_SERVER_ERROR",
    message: config.NODE_ENV === "production" ? "حدث خطأ داخلي." : (error instanceof Error ? error.message : String(error))
  });
});

const shutdown = async (signal: string) => {
  app.log.info({ signal }, "Shutting down API");
  await app.close();
  await pool.end();
  process.exit(0);
};
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

try {
  await app.listen({ host: config.API_HOST, port: config.API_PORT });
} catch (error) {
  app.log.error(error);
  await pool.end();
  process.exit(1);
}