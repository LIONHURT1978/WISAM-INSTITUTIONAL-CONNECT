import type { FastifyInstance } from "fastify";
import { z } from "zod";
import argon2 from "argon2";
import { pool } from "./db.js";
import { requireSuperAdmin } from "./auth.js";

const createUserSchema = z.object({
  username: z.string().trim().min(3).max(64).regex(/^[\p{L}\p{N}._-]+$/u),
  displayName: z.string().trim().min(2).max(160),
  password: z.string().min(12).max(256),
  departmentId: z.string().uuid().nullable().optional(),
  roleIds: z.array(z.string().uuid()).max(30).default([])
});
const departmentSchema = z.object({ name: z.string().trim().min(2).max(120), code: z.string().trim().max(32).optional() });

export async function registerAdminRoutes(app: FastifyInstance) {
  app.get("/admin/users", { preHandler: requireSuperAdmin }, async (request) => {
    const result = await pool.query(
      "SELECT id, username, display_name, department_id, is_active, is_super_admin, created_at FROM users WHERE organization_id = $1 ORDER BY created_at DESC LIMIT 500",
      [request.user.organizationId]
    );
    return { users: result.rows };
  });

  app.post("/admin/users", { preHandler: requireSuperAdmin }, async (request, reply) => {
    const parsed = createUserSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
    const input = parsed.data;
    const hash = await argon2.hash(input.password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (input.departmentId) {
        const department = await client.query("SELECT id FROM departments WHERE id = $1 AND organization_id = $2", [input.departmentId, request.user.organizationId]);
        if (!department.rowCount) { await client.query("ROLLBACK"); return reply.code(400).send({ error: "INVALID_DEPARTMENT" }); }
      }
      const inserted = await client.query(
        "INSERT INTO users (organization_id, department_id, username, display_name, password_hash, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, username, display_name, department_id, is_active, created_at",
        [request.user.organizationId, input.departmentId ?? null, input.username, input.displayName, hash, request.user.sub]
      );
      for (const roleId of input.roleIds) {
        const role = await client.query("SELECT id FROM roles WHERE id = $1 AND organization_id = $2", [roleId, request.user.organizationId]);
        if (!role.rowCount) { await client.query("ROLLBACK"); return reply.code(400).send({ error: "INVALID_ROLE", roleId }); }
        await client.query("INSERT INTO user_roles (user_id, role_id, assigned_by) VALUES ($1, $2, $3)", [inserted.rows[0].id, roleId, request.user.sub]);
      }
      await client.query("INSERT INTO audit_events (organization_id, actor_user_id, action, target_type, target_id) VALUES ($1, $2, 'user.created', 'user', $3)", [request.user.organizationId, request.user.sub, inserted.rows[0].id]);
      await client.query("COMMIT");
      return reply.code(201).send({ user: inserted.rows[0] });
    } catch (error) {
      await client.query("ROLLBACK");
      if ((error as { code?: string }).code === "23505") return reply.code(409).send({ error: "USERNAME_EXISTS" });
      request.log.error(error);
      return reply.code(500).send({ error: "USER_CREATE_FAILED" });
    } finally { client.release(); }
  });

  app.patch("/admin/users/:userId/status", { preHandler: requireSuperAdmin }, async (request, reply) => {
    const params = z.object({ userId: z.string().uuid() }).safeParse(request.params);
    const body = z.object({ isActive: z.boolean() }).safeParse(request.body);
    if (!params.success || !body.success) return reply.code(400).send({ error: "VALIDATION_ERROR" });
    if (params.data.userId === request.user.sub && !body.data.isActive) return reply.code(400).send({ error: "CANNOT_DISABLE_SELF" });
    const result = await pool.query(
      "UPDATE users SET is_active = $1, updated_at = now() WHERE id = $2 AND organization_id = $3 AND is_super_admin = FALSE RETURNING id, username, is_active",
      [body.data.isActive, params.data.userId, request.user.organizationId]
    );
    if (!result.rowCount) return reply.code(404).send({ error: "USER_NOT_FOUND_OR_PROTECTED" });
    await pool.query("INSERT INTO audit_events (organization_id, actor_user_id, action, target_type, target_id) VALUES ($1, $2, $3, 'user', $4)", [request.user.organizationId, request.user.sub, body.data.isActive ? "user.enabled" : "user.disabled", params.data.userId]);
    return { user: result.rows[0] };
  });

  app.get("/admin/departments", { preHandler: requireSuperAdmin }, async (request) => {
    const result = await pool.query("SELECT id, name, code, created_at FROM departments WHERE organization_id = $1 ORDER BY name", [request.user.organizationId]);
    return { departments: result.rows };
  });

  app.post("/admin/departments", { preHandler: requireSuperAdmin }, async (request, reply) => {
    const parsed = departmentSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "VALIDATION_ERROR" });
    try {
      const result = await pool.query("INSERT INTO departments (organization_id, name, code) VALUES ($1, $2, $3) RETURNING id, name, code, created_at", [request.user.organizationId, parsed.data.name, parsed.data.code || null]);
      await pool.query("INSERT INTO audit_events (organization_id, actor_user_id, action, target_type, target_id) VALUES ($1, $2, 'department.created', 'department', $3)", [request.user.organizationId, request.user.sub, result.rows[0].id]);
      return reply.code(201).send({ department: result.rows[0] });
    } catch (error) {
      if ((error as { code?: string }).code === "23505") return reply.code(409).send({ error: "DEPARTMENT_EXISTS" });
      throw error;
    }
  });
}