import { createHash, timingSafeEqual } from "node:crypto";
import argon2 from "argon2";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { pool } from "./db.js";
import { config } from "./config.js";

const bootstrapSchema = z.object({
  setupSecret: z.string().min(1).max(512),
  organizationName: z.string().trim().min(2).max(160),
  username: z.string().trim().min(3).max(64).regex(/^[\p{L}\p{N}._-]+$/u),
  displayName: z.string().trim().min(2).max(160),
  password: z.string().min(12).max(256)
});
const loginSchema = z.object({
  username: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(256)
});

function safeSecretEqual(candidate: string, expected: string): boolean {
  const a = createHash("sha256").update(candidate, "utf8").digest();
  const b = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(a, b);
}

type JwtUser = { sub: string; username: string; organizationId: string; isSuperAdmin: boolean };
declare module "@fastify/jwt" {
  interface FastifyJWT { payload: JwtUser; user: JwtUser }
}

export async function requireAuth(request: FastifyRequest, reply: FastifyReply) {
  try {
    await request.jwtVerify();
    const current = await pool.query(
      "SELECT is_active, is_super_admin FROM users WHERE id = $1 AND organization_id = $2 LIMIT 1",
      [request.user.sub, request.user.organizationId]
    );
    if (!current.rows[0]?.is_active || current.rows[0]?.is_super_admin !== request.user.isSuperAdmin) {
      return reply.code(401).send({ error: "ACCOUNT_DISABLED", message: "الحساب غير فعال." });
    }
  } catch {
    return reply.code(401).send({ error: "UNAUTHORIZED", message: "يرجى تسجيل الدخول." });
  }
}
export async function requireSuperAdmin(request: FastifyRequest, reply: FastifyReply) {
  await requireAuth(request, reply);
  if (reply.sent) return;
  if (!request.user.isSuperAdmin) return reply.code(403).send({ error: "FORBIDDEN", message: "هذه العملية متاحة لمدير النظام فقط." });
}

export async function registerAuthRoutes(app: FastifyInstance) {
  app.get("/auth/bootstrap/status", async (_request, reply) => {
    try {
      const state = await pool.query("SELECT consumed_at FROM bootstrap_state WHERE singleton_id = TRUE");
      if (state.rowCount !== 1) return reply.code(503).send({ error: "BOOTSTRAP_STATE_MISSING" });
      return { bootstrapRequired: !state.rows[0].consumed_at };
    } catch {
      return reply.code(503).send({ error: "DATABASE_NOT_READY" });
    }
  });

  app.post("/auth/bootstrap", { config: { rateLimit: { max: 5, timeWindow: "15 minutes" } } }, async (request, reply) => {
    const parsed = bootstrapSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
    const input = parsed.data;
    if (!safeSecretEqual(input.setupSecret, config.BOOTSTRAP_SETUP_SECRET))
      return reply.code(403).send({ error: "INVALID_SETUP_SECRET", message: "رمز التهيئة غير صحيح." });

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock($1)", [78120411]);
      const state = await client.query("SELECT consumed_at FROM bootstrap_state WHERE singleton_id = TRUE FOR UPDATE");
      if (state.rowCount !== 1 || state.rows[0].consumed_at) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "BOOTSTRAP_CLOSED", message: "تم إنشاء مدير النظام مسبقاً." });
      }
      const existing = await client.query("SELECT id FROM users WHERE is_super_admin = TRUE LIMIT 1");
      if (existing.rowCount) {
        await client.query("UPDATE bootstrap_state SET consumed_at = now(), consumed_by = $1 WHERE singleton_id = TRUE", [existing.rows[0].id]);
        await client.query("COMMIT");
        return reply.code(409).send({ error: "BOOTSTRAP_CLOSED", message: "تم إنشاء مدير النظام مسبقاً." });
      }

      const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
      const org = await client.query("INSERT INTO organizations (name) VALUES ($1) RETURNING id", [input.organizationName]);
      const user = await client.query(
        `INSERT INTO users (organization_id, username, display_name, password_hash, is_active, is_super_admin)
         VALUES ($1, $2, $3, $4, TRUE, TRUE)
         RETURNING id, username, display_name, organization_id`,
        [org.rows[0].id, input.username, input.displayName, passwordHash]
      );
      await client.query("UPDATE bootstrap_state SET consumed_at = now(), consumed_by = $1 WHERE singleton_id = TRUE", [user.rows[0].id]);
      await client.query("INSERT INTO audit_events (organization_id, actor_user_id, action, target_type, target_id) VALUES ($1, $2, 'system.bootstrap.completed', 'user', $2)", [org.rows[0].id, user.rows[0].id]);
      await client.query("COMMIT");

      const token = app.jwt.sign({ sub: user.rows[0].id, username: user.rows[0].username, organizationId: user.rows[0].organization_id, isSuperAdmin: true }, { expiresIn: "15m" });
      return reply.code(201).send({ token, user: { id: user.rows[0].id, username: user.rows[0].username, displayName: user.rows[0].display_name, isSuperAdmin: true } });
    } catch (error) {
      await client.query("ROLLBACK");
      request.log.error(error);
      if ((error as { code?: string }).code === "23505") return reply.code(409).send({ error: "USERNAME_EXISTS", message: "اسم المستخدم مستخدم مسبقاً." });
      return reply.code(500).send({ error: "BOOTSTRAP_FAILED", message: "تعذر إكمال التهيئة." });
    } finally { client.release(); }
  });

  app.post("/auth/login", { config: { rateLimit: { max: 10, timeWindow: "15 minutes" } } }, async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "VALIDATION_ERROR" });
    const result = await pool.query(
      `SELECT id, organization_id, username, display_name, password_hash, is_active, is_super_admin
       FROM users WHERE lower(username) = lower($1) LIMIT 1`, [parsed.data.username]
    );
    const user = result.rows[0];
    if (!user || !user.is_active) return reply.code(401).send({ error: "INVALID_CREDENTIALS", message: "اسم المستخدم أو كلمة المرور غير صحيحة." });
    const valid = await argon2.verify(user.password_hash, parsed.data.password).catch(() => false);
    if (!valid) return reply.code(401).send({ error: "INVALID_CREDENTIALS", message: "اسم المستخدم أو كلمة المرور غير صحيحة." });
    const token = app.jwt.sign({ sub: user.id, username: user.username, organizationId: user.organization_id, isSuperAdmin: user.is_super_admin }, { expiresIn: "15m" });
    await pool.query("INSERT INTO audit_events (organization_id, actor_user_id, action, target_type, target_id) VALUES ($1, $2, 'auth.login', 'user', $2)", [user.organization_id, user.id]);
    return { token, user: { id: user.id, username: user.username, displayName: user.display_name, isSuperAdmin: user.is_super_admin } };
  });

  app.get("/auth/me", { preHandler: requireAuth }, async (request, reply) => {
    const result = await pool.query(
      "SELECT id, username, display_name, organization_id, department_id, is_active, is_super_admin FROM users WHERE id = $1 LIMIT 1",
      [request.user.sub]
    );
    const user = result.rows[0];
    if (!user || !user.is_active) return reply.code(401).send({ error: "ACCOUNT_DISABLED" });
    return { id: user.id, username: user.username, displayName: user.display_name, organizationId: user.organization_id, departmentId: user.department_id, isSuperAdmin: user.is_super_admin };
  });
}