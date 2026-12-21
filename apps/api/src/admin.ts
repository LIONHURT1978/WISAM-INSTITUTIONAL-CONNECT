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
      "SELECT u.id, u.username, u.display_name, u.department_id, u.is_active, u.is_super_admin, u.created_at,
        COALESCE(json_agg(json_build_object('id', r.id, 'name', r.name)) FILTER (WHERE r.id IS NOT NULL), '[]'::json) AS roles
       FROM users u
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN roles r ON r.id = ur.role_id
       WHERE u.organization_id = $1
       GROUP BY u.id
       ORDER BY u.created_at DESC LIMIT 500",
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

  app.get("/admin/permissions", { preHandler: requireSuperAdmin }, async () => {
    const result = await pool.query("SELECT id, code, description FROM permissions ORDER BY code");
    return { permissions: result.rows };
  });

  app.get("/admin/roles", { preHandler: requireSuperAdmin }, async (request) => {
    const result = await pool.query(
      `SELECT r.id, r.name, r.description,
        COALESCE(json_agg(json_build_object('id', p.id, 'code', p.code, 'description', p.description))
          FILTER (WHERE p.id IS NOT NULL), '[]'::json) AS permissions
       FROM roles r
       LEFT JOIN role_permissions rp ON rp.role_id = r.id
       LEFT JOIN permissions p ON p.id = rp.permission_id
       WHERE r.organization_id = $1
       GROUP BY r.id ORDER BY r.name`,
      [request.user.organizationId]
    );
    return { roles: result.rows };
  });

  app.post("/admin/roles", { preHandler: requireSuperAdmin }, async (request, reply) => {
    const parsed = z.object({
      name: z.string().trim().min(2).max(100),
      description: z.string().trim().max(500).optional(),
      permissionIds: z.array(z.string().uuid()).max(100).default([])
    }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const role = await client.query(
        "INSERT INTO roles (organization_id, name, description) VALUES ($1, $2, $3) RETURNING id, name, description",
        [request.user.organizationId, parsed.data.name, parsed.data.description ?? null]
      );
      for (const permissionId of parsed.data.permissionIds) {
        const permission = await client.query("SELECT id FROM permissions WHERE id = $1", [permissionId]);
        if (!permission.rowCount) {
          await client.query("ROLLBACK");
          return reply.code(400).send({ error: "INVALID_PERMISSION", permissionId });
        }
        await client.query("INSERT INTO role_permissions (role_id, permission_id) VALUES ($1, $2)", [role.rows[0].id, permissionId]);
      }
      await client.query(
        "INSERT INTO audit_events (organization_id, actor_user_id, action, target_type, target_id) VALUES ($1, $2, 'role.created', 'role', $3)",
        [request.user.organizationId, request.user.sub, role.rows[0].id]
      );
      await client.query("COMMIT");
      return reply.code(201).send({ role: role.rows[0] });
    } catch (error) {
      await client.query("ROLLBACK");
      if ((error as { code?: string }).code === "23505") return reply.code(409).send({ error: "ROLE_EXISTS" });
      request.log.error(error);
      return reply.code(500).send({ error: "ROLE_CREATE_FAILED" });
    } finally { client.release(); }
  });

  app.get("/admin/audit", { preHandler: requireSuperAdmin }, async (request) => {
    const result = await pool.query(
      `SELECT a.id, a.action, a.target_type, a.target_id, a.metadata, a.created_at,
        u.username AS actor_username, u.display_name AS actor_display_name
       FROM audit_events a
       LEFT JOIN users u ON u.id = a.actor_user_id
       WHERE a.organization_id = $1
       ORDER BY a.created_at DESC LIMIT 100`,
      [request.user.organizationId]
    );
    return { events: result.rows };
  });

}
