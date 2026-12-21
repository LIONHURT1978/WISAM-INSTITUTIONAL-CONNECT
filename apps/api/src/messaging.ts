import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, unlink } from "node:fs/promises";
import { basename, join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { pool } from "./db.js";
import { config } from "./config.js";
import { requireAuth } from "./auth.js";

const directSchema = z.object({ userId: z.string().uuid() });
const groupSchema = z.object({
  title: z.string().trim().min(2).max(120),
  memberIds: z.array(z.string().uuid()).max(100).default([])
});
const messageSchema = z.object({
  id: z.string().uuid(),
  body: z.string().trim().max(10000).optional(),
  attachmentIds: z.array(z.string().uuid()).max(10).default([])
});
const uuidParams = z.object({ conversationId: z.string().uuid() });
const fileParams = z.object({ fileId: z.string().uuid() });
const safeFilename = (name: string) => basename(name).replace(/[\u0000-\u001f\u007f/\\]/g, "_").slice(0, 180) || "file";

export async function registerMessagingRoutes(app: FastifyInstance) {
  app.get("/messaging/contacts", { preHandler: requireAuth }, async (request) => {
    const result = await pool.query(
      `SELECT u.id, u.username, u.display_name, u.department_id, d.name AS department_name
       FROM users u LEFT JOIN departments d ON d.id = u.department_id
       WHERE u.organization_id = $1 AND u.is_active = TRUE AND u.id <> $2
       ORDER BY d.name NULLS LAST, u.display_name LIMIT 1000`,
      [request.user.organizationId, request.user.sub]
    );
    return { contacts: result.rows };
  });

  app.get("/messaging/conversations", { preHandler: requireAuth }, async (request) => {
    const result = await pool.query(
      `SELECT c.id, c.kind, c.title, c.created_at,
        lm.body AS last_message, lm.created_at AS last_message_at,
        (SELECT COUNT(*)::int FROM conversation_members cm2 WHERE cm2.conversation_id = c.id AND cm2.left_at IS NULL) AS member_count,
        (SELECT COUNT(*)::int FROM messages um WHERE um.conversation_id = c.id AND um.deleted_at IS NULL
          AND um.sender_id <> $1 AND um.created_at > COALESCE(cm.last_read_at, to_timestamp(0))) AS unread_count,
        COALESCE((SELECT json_agg(json_build_object('id', u.id, 'displayName', u.display_name, 'username', u.username))
          FROM conversation_members cm3 JOIN users u ON u.id = cm3.user_id
          WHERE cm3.conversation_id = c.id AND cm3.left_at IS NULL AND u.id <> $1), '[]'::json) AS participants
       FROM conversations c
       JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = $1 AND cm.left_at IS NULL
       LEFT JOIN LATERAL (SELECT body, created_at FROM messages WHERE conversation_id = c.id AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1) lm ON TRUE
       WHERE c.organization_id = $2
       ORDER BY COALESCE(lm.created_at, c.created_at) DESC LIMIT 200`,
      [request.user.sub, request.user.organizationId]
    );
    return { conversations: result.rows };
  });

  app.post("/messaging/conversations/direct", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = directSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "VALIDATION_ERROR" });
    if (parsed.data.userId === request.user.sub) return reply.code(400).send({ error: "CANNOT_MESSAGE_SELF" });
    const target = await pool.query(
      "SELECT id FROM users WHERE id = $1 AND organization_id = $2 AND is_active = TRUE",
      [parsed.data.userId, request.user.organizationId]
    );
    if (!target.rowCount) return reply.code(404).send({ error: "USER_NOT_FOUND" });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const pair = [request.user.sub, parsed.data.userId].sort();
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [pair.join(":")]);
      const existing = await client.query(
        `SELECT c.id FROM conversations c
         JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.left_at IS NULL
         WHERE c.organization_id = $1 AND c.kind = 'direct' AND cm.user_id = ANY($2::uuid[])
         GROUP BY c.id HAVING COUNT(*) = 2 AND COUNT(DISTINCT cm.user_id) = 2 LIMIT 1`,
        [request.user.organizationId, pair]
      );
      if (existing.rowCount) {
        await client.query("COMMIT");
        return { conversationId: existing.rows[0].id, existing: true };
      }
      const conversation = await client.query(
        "INSERT INTO conversations (organization_id, kind, created_by) VALUES ($1, 'direct', $2) RETURNING id",
        [request.user.organizationId, request.user.sub]
      );
      await client.query(
        "INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2), ($1, $3)",
        [conversation.rows[0].id, request.user.sub, parsed.data.userId]
      );
      await client.query("COMMIT");
      return reply.code(201).send({ conversationId: conversation.rows[0].id, existing: false });
    } catch (error) {
      await client.query("ROLLBACK");
      request.log.error(error);
      return reply.code(500).send({ error: "CONVERSATION_CREATE_FAILED" });
    } finally { client.release(); }
  });

  app.post("/messaging/conversations/group", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = groupSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
    const memberIds = [...new Set([request.user.sub, ...parsed.data.memberIds])];
    if (memberIds.length < 2) return reply.code(400).send({ error: "GROUP_NEEDS_MEMBERS" });
    const valid = await pool.query(
      "SELECT id FROM users WHERE organization_id = $1 AND is_active = TRUE AND id = ANY($2::uuid[])",
      [request.user.organizationId, memberIds]
    );
    if (valid.rowCount !== memberIds.length) return reply.code(400).send({ error: "INVALID_GROUP_MEMBER" });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const conversation = await client.query(
        "INSERT INTO conversations (organization_id, kind, title, created_by) VALUES ($1, 'group', $2, $3) RETURNING id",
        [request.user.organizationId, parsed.data.title, request.user.sub]
      );
      for (const memberId of memberIds) {
        await client.query("INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2)", [conversation.rows[0].id, memberId]);
      }
      await client.query("INSERT INTO audit_events (organization_id, actor_user_id, action, target_type, target_id) VALUES ($1, $2, 'conversation.group_created', 'conversation', $3)",
        [request.user.organizationId, request.user.sub, conversation.rows[0].id]);
      await client.query("COMMIT");
      return reply.code(201).send({ conversationId: conversation.rows[0].id });
    } catch (error) {
      await client.query("ROLLBACK");
      request.log.error(error);
      return reply.code(500).send({ error: "GROUP_CREATE_FAILED" });
    } finally { client.release(); }
  });

  app.get("/messaging/conversations/:conversationId/messages", { preHandler: requireAuth }, async (request, reply) => {
    const params = uuidParams.safeParse(request.params);
    const query = z.object({ before: z.string().datetime().optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }).safeParse(request.query);
    if (!params.success || !query.success) return reply.code(400).send({ error: "VALIDATION_ERROR" });
    const member = await pool.query(
      "SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2 AND left_at IS NULL",
      [params.data.conversationId, request.user.sub]
    );
    if (!member.rowCount) return reply.code(403).send({ error: "NOT_CONVERSATION_MEMBER" });
    const result = await pool.query(
      `SELECT m.id, m.sender_id, u.display_name AS sender_name, m.body, m.created_at, m.edited_at,
        COALESCE((SELECT json_agg(json_build_object('id', f.id, 'name', f.original_name, 'size', f.size_bytes, 'mediaType', f.media_type))
          FROM message_attachments ma JOIN file_objects f ON f.id = ma.file_id WHERE ma.message_id = m.id), '[]'::json) AS attachments
       FROM messages m JOIN users u ON u.id = m.sender_id
       WHERE m.conversation_id = $1 AND m.deleted_at IS NULL AND ($2::timestamptz IS NULL OR m.created_at < $2)
       ORDER BY m.created_at DESC LIMIT $3`,
      [params.data.conversationId, query.data.before ?? null, query.data.limit]
    );
    await pool.query("UPDATE conversation_members SET last_read_at = now() WHERE conversation_id = $1 AND user_id = $2", [params.data.conversationId, request.user.sub]);
    return { messages: result.rows.reverse() };
  });

  app.post("/messaging/conversations/:conversationId/messages", { preHandler: requireAuth }, async (request, reply) => {
    const params = uuidParams.safeParse(request.params);
    const parsed = messageSchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: "VALIDATION_ERROR" });
    if (!parsed.data.body && parsed.data.attachmentIds.length === 0) return reply.code(400).send({ error: "EMPTY_MESSAGE" });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const member = await client.query(
        "SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2 AND left_at IS NULL FOR UPDATE",
        [params.data.conversationId, request.user.sub]
      );
      if (!member.rowCount) { await client.query("ROLLBACK"); return reply.code(403).send({ error: "NOT_CONVERSATION_MEMBER" }); }
      if (parsed.data.attachmentIds.length) {
        const files = await client.query(
          "SELECT id FROM file_objects WHERE id = ANY($1::uuid[]) AND organization_id = $2 AND uploaded_by = $3",
          [parsed.data.attachmentIds, request.user.organizationId, request.user.sub]
        );
        if (files.rowCount !== parsed.data.attachmentIds.length) { await client.query("ROLLBACK"); return reply.code(400).send({ error: "INVALID_ATTACHMENT" }); }
      }
      const inserted = await client.query(
        "INSERT INTO messages (id, conversation_id, sender_id, body) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING RETURNING id, conversation_id, sender_id, body, created_at",
        [parsed.data.id, params.data.conversationId, request.user.sub, parsed.data.body ?? null]
      );
      if (!inserted.rowCount) {
        const existing = await client.query("SELECT id, conversation_id, sender_id, body, created_at FROM messages WHERE id = $1 AND sender_id = $2 AND conversation_id = $3",
          [parsed.data.id, request.user.sub, params.data.conversationId]);
        if (!existing.rowCount) { await client.query("ROLLBACK"); return reply.code(409).send({ error: "MESSAGE_ID_CONFLICT" }); }
        await client.query("COMMIT");
        return { message: existing.rows[0], duplicate: true };
      }
      for (const fileId of parsed.data.attachmentIds) {
        await client.query("INSERT INTO message_attachments (message_id, file_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [parsed.data.id, fileId]);
      }
      await client.query("INSERT INTO audit_events (organization_id, actor_user_id, action, target_type, target_id) VALUES ($1, $2, 'message.sent', 'message', $3)",
        [request.user.organizationId, request.user.sub, parsed.data.id]);
      await client.query(
        "INSERT INTO sync_events (organization_id, conversation_id, event_type, entity_id, payload) VALUES ($1,$2,'message.created',$3,$4)",
        [request.user.organizationId, params.data.conversationId, parsed.data.id, { message: { ...inserted.rows[0], attachments: parsed.data.attachmentIds } }]
      );
      await client.query("COMMIT");
      return reply.code(201).send({ message: { ...inserted.rows[0], attachments: parsed.data.attachmentIds }, duplicate: false });
    } catch (error) {
      await client.query("ROLLBACK");
      request.log.error(error);
      return reply.code(500).send({ error: "MESSAGE_SEND_FAILED" });
    } finally { client.release(); }
  });

  app.post("/messaging/conversations/:conversationId/read", { preHandler: requireAuth }, async (request, reply) => {
    const params = uuidParams.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "VALIDATION_ERROR" });
    const updated = await pool.query(
      "UPDATE conversation_members SET last_read_at = now() WHERE conversation_id = $1 AND user_id = $2 AND left_at IS NULL RETURNING conversation_id",
      [params.data.conversationId, request.user.sub]
    );
    if (!updated.rowCount) return reply.code(403).send({ error: "NOT_CONVERSATION_MEMBER" });
    return { success: true };
  });

  app.get("/files", { preHandler: requireAuth }, async (request) => {
    const result = await pool.query(
      `SELECT DISTINCT f.id, f.original_name, f.media_type, f.size_bytes, f.sha256, f.created_at, u.display_name AS uploaded_by_name
       FROM file_objects f JOIN users u ON u.id = f.uploaded_by
       WHERE f.organization_id = $1 AND (
         f.uploaded_by = $2 OR EXISTS (
           SELECT 1 FROM message_attachments ma JOIN messages m ON m.id = ma.message_id
           JOIN conversation_members cm ON cm.conversation_id = m.conversation_id
           WHERE ma.file_id = f.id AND cm.user_id = $2 AND cm.left_at IS NULL
         ))
       ORDER BY f.created_at DESC LIMIT 300`,
      [request.user.organizationId, request.user.sub]
    );
    return { files: result.rows };
  });

  app.post("/files/upload", { preHandler: requireAuth }, async (request, reply) => {
    const upload = await request.file();
    if (!upload) return reply.code(400).send({ error: "FILE_REQUIRED" });
    const originalName = safeFilename(upload.filename);
    const mediaType = upload.mimetype.slice(0, 120) || "application/octet-stream";
    const storageKey = randomUUID();
    await mkdir(config.FILE_STORAGE_DIR, { recursive: true });
    const fullPath = join(config.FILE_STORAGE_DIR, storageKey);
    const hash = createHash("sha256");
    let size = 0;
    try {
      await pipeline(upload.file, new Transform({
        transform(chunk: Buffer, _encoding, callback) { size += chunk.length; hash.update(chunk); callback(null, chunk); }
      }), createWriteStream(fullPath, { flags: "wx" }));
      if (upload.file.truncated) throw new Error("FILE_TOO_LARGE");
      const result = await pool.query(
        "INSERT INTO file_objects (organization_id, uploaded_by, original_name, media_type, size_bytes, sha256, storage_key) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, original_name, media_type, size_bytes, sha256, created_at",
        [request.user.organizationId, request.user.sub, originalName, mediaType, size, hash.digest("hex"), storageKey]
      );
      return reply.code(201).send({ file: result.rows[0] });
    } catch (error) {
      await unlink(fullPath).catch(() => undefined);
      if (error instanceof Error && error.message === "FILE_TOO_LARGE") return reply.code(413).send({ error: "FILE_TOO_LARGE" });
      request.log.error(error);
      return reply.code(500).send({ error: "FILE_UPLOAD_FAILED" });
    }
  });

  app.get("/files/:fileId/download", { preHandler: requireAuth }, async (request, reply) => {
    const params = fileParams.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "VALIDATION_ERROR" });
    const result = await pool.query(
      `SELECT f.id, f.original_name, f.media_type, f.size_bytes, f.storage_key
       FROM file_objects f WHERE f.id = $1 AND f.organization_id = $2 AND (
         f.uploaded_by = $3 OR EXISTS (
           SELECT 1 FROM message_attachments ma JOIN messages m ON m.id = ma.message_id
           JOIN conversation_members cm ON cm.conversation_id = m.conversation_id
           WHERE ma.file_id = f.id AND cm.user_id = $3 AND cm.left_at IS NULL
         )) LIMIT 1`,
      [params.data.fileId, request.user.organizationId, request.user.sub]
    );
    if (!result.rowCount || !result.rows[0].storage_key) return reply.code(404).send({ error: "FILE_NOT_FOUND" });
    const file = result.rows[0];
    const path = join(config.FILE_STORAGE_DIR, basename(file.storage_key));
    reply.header("Content-Type", "application/octet-stream");
    reply.header("Content-Length", String(file.size_bytes));
    reply.header("Content-Disposition", `attachment; filename="download"; filename*=UTF-8''${encodeURIComponent(file.original_name)}`);
    reply.header("X-Content-Type-Options", "nosniff");
    return reply.send(createReadStream(path));
  });
}
