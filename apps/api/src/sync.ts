import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { pool } from "./db.js";
import { requireAuth } from "./auth.js";

const deviceSchema = z.object({ deviceLabel: z.string().trim().min(2).max(100) });
const operationSchema = z.object({
  id: z.string().uuid(),
  type: z.literal("message.send"),
  clientCreatedAt: z.string().datetime(),
  schemaVersion: z.number().int().min(1).max(10).default(1),
  payload: z.object({
    conversationId: z.string().uuid(),
    body: z.string().trim().max(10000).optional(),
    attachmentIds: z.array(z.string().uuid()).max(10).default([])
  })
});
const pushSchema = z.object({ deviceId: z.string().uuid(), operations: z.array(operationSchema).min(1).max(50) });
const pullSchema = z.object({ deviceId: z.string().uuid(), cursor: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(1).max(200).default(100) });

export async function registerSyncRoutes(app: FastifyInstance) {
  app.post("/sync/devices/register", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = deviceSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "VALIDATION_ERROR" });
    const result = await pool.query(
      `INSERT INTO devices (user_id, device_label) VALUES ($1, $2)
       RETURNING id, device_label, created_at`,
      [request.user.sub, parsed.data.deviceLabel]
    );
    await pool.query(
      "INSERT INTO device_sync_cursors (device_id, last_server_cursor) VALUES ($1, 0) ON CONFLICT (device_id) DO NOTHING",
      [result.rows[0].id]
    );
    return reply.code(201).send({ device: { id: result.rows[0].id, label: result.rows[0].device_label, createdAt: result.rows[0].created_at }, cursor: 0 });
  });

  app.get("/sync/devices", { preHandler: requireAuth }, async (request) => {
    const result = await pool.query(
      `SELECT id, device_label, created_at, last_seen_at, last_sync_at
       FROM devices WHERE user_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC`,
      [request.user.sub]
    );
    return { devices: result.rows };
  });

  app.post("/sync/devices/:deviceId/revoke", { preHandler: requireAuth }, async (request, reply) => {
    const params = z.object({ deviceId: z.string().uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "VALIDATION_ERROR" });
    const result = await pool.query(
      "UPDATE devices SET revoked_at = now() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL RETURNING id",
      [params.data.deviceId, request.user.sub]
    );
    if (!result.rowCount) return reply.code(404).send({ error: "DEVICE_NOT_FOUND" });
    return { success: true };
  });

  app.post("/sync/push", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = pushSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
    const client = await pool.connect();
    const outcomes: Array<{ id: string; status: string; messageId?: string; reason?: string }> = [];
    try {
      await client.query("BEGIN");
      const device = await client.query(
        "SELECT id FROM devices WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL FOR UPDATE",
        [parsed.data.deviceId, request.user.sub]
      );
      if (!device.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "DEVICE_NOT_REGISTERED" });
      }
      for (const operation of parsed.data.operations) {
        const duplicate = await client.query(
          "SELECT status, result, device_id, user_id FROM sync_operations WHERE id = $1",
          [operation.id]
        );
        if (duplicate.rowCount) {
          if (duplicate.rows[0].device_id !== parsed.data.deviceId || duplicate.rows[0].user_id !== request.user.sub) {
            outcomes.push({ id: operation.id, status: "rejected", reason: "OPERATION_ID_CONFLICT" });
          } else {
            outcomes.push({ id: operation.id, status: duplicate.rows[0].status, messageId: duplicate.rows[0].result?.messageId });
          }
          continue;
        }
        const conversation = await client.query(
          `SELECT c.id FROM conversations c
           JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = $2 AND cm.left_at IS NULL
           WHERE c.id = $1 AND c.organization_id = $3 FOR UPDATE OF c`,
          [operation.payload.conversationId, request.user.sub, request.user.organizationId]
        );
        if (!conversation.rowCount || (!operation.payload.body && !operation.payload.attachmentIds.length)) {
          await client.query(
            "INSERT INTO sync_operations (id, device_id, user_id, operation_type, payload, status, result, client_created_at, schema_version, processed_at) VALUES ($1,$2,$3,$4,$5,'rejected',$6,$7,$8,now())",
            [operation.id, parsed.data.deviceId, request.user.sub, operation.type, operation.payload, { reason: "NOT_ALLOWED_OR_EMPTY" }, operation.clientCreatedAt, operation.schemaVersion]
          );
          outcomes.push({ id: operation.id, status: "rejected", reason: "NOT_ALLOWED_OR_EMPTY" });
          continue;
        }
        if (operation.payload.attachmentIds.length) {
          const files = await client.query(
            "SELECT id FROM file_objects WHERE id = ANY($1::uuid[]) AND organization_id = $2 AND uploaded_by = $3",
            [operation.payload.attachmentIds, request.user.organizationId, request.user.sub]
          );
          if (files.rowCount !== operation.payload.attachmentIds.length) {
            await client.query(
              "INSERT INTO sync_operations (id, device_id, user_id, operation_type, payload, status, result, client_created_at, schema_version, processed_at) VALUES ($1,$2,$3,$4,$5,'rejected',$6,$7,$8,now())",
              [operation.id, parsed.data.deviceId, request.user.sub, operation.type, operation.payload, { reason: "INVALID_ATTACHMENT" }, operation.clientCreatedAt, operation.schemaVersion]
            );
            outcomes.push({ id: operation.id, status: "rejected", reason: "INVALID_ATTACHMENT" });
            continue;
          }
        }
        const inserted = await client.query(
          `INSERT INTO messages (id, conversation_id, sender_id, body, client_created_at)
           VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING RETURNING id, conversation_id, sender_id, body, created_at`,
          [operation.id, operation.payload.conversationId, request.user.sub, operation.payload.body ?? null, operation.clientCreatedAt]
        );
        if (!inserted.rowCount) {
          const existing = await client.query("SELECT id, sender_id, conversation_id FROM messages WHERE id = $1", [operation.id]);
          if (!existing.rowCount || existing.rows[0].sender_id !== request.user.sub || existing.rows[0].conversation_id !== operation.payload.conversationId) {
            await client.query("INSERT INTO sync_operations (id, device_id, user_id, operation_type, payload, status, result, client_created_at, schema_version, processed_at) VALUES ($1,$2,$3,$4,$5,'rejected',$6,$7,$8,now())",
              [operation.id, parsed.data.deviceId, request.user.sub, operation.type, operation.payload, { reason: "MESSAGE_ID_CONFLICT" }, operation.clientCreatedAt, operation.schemaVersion]);
            outcomes.push({ id: operation.id, status: "rejected", reason: "MESSAGE_ID_CONFLICT" });
            continue;
          }
        }
        for (const fileId of operation.payload.attachmentIds) {
          await client.query("INSERT INTO message_attachments (message_id, file_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [operation.id, fileId]);
        }
        const message = inserted.rows[0] ?? (await client.query("SELECT id, conversation_id, sender_id, body, created_at FROM messages WHERE id = $1", [operation.id])).rows[0];
        const event = await client.query(
          "INSERT INTO sync_events (organization_id, conversation_id, event_type, entity_id, payload) VALUES ($1,$2,'message.created',$3,$4) RETURNING id",
          [request.user.organizationId, operation.payload.conversationId, operation.id, { message: { ...message, attachments: operation.payload.attachmentIds } }]
        );
        await client.query(
          "INSERT INTO sync_operations (id, device_id, user_id, operation_type, payload, status, result, client_created_at, schema_version, processed_at) VALUES ($1,$2,$3,$4,$5,'accepted',$6,$7,$8,now())",
          [operation.id, parsed.data.deviceId, request.user.sub, operation.type, operation.payload, { messageId: operation.id, cursor: event.rows[0].id }, operation.clientCreatedAt, operation.schemaVersion]
        );
        outcomes.push({ id: operation.id, status: "accepted", messageId: operation.id });
      }
      await client.query("UPDATE devices SET last_seen_at = now(), last_sync_at = now() WHERE id = $1", [parsed.data.deviceId]);
      await client.query("COMMIT");
      return { outcomes };
    } catch (error) {
      await client.query("ROLLBACK");
      request.log.error(error);
      return reply.code(500).send({ error: "SYNC_PUSH_FAILED" });
    } finally { client.release(); }
  });

  app.post("/sync/pull", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = pullSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "VALIDATION_ERROR" });
    const device = await pool.query(
      "SELECT id FROM devices WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL",
      [parsed.data.deviceId, request.user.sub]
    );
    if (!device.rowCount) return reply.code(403).send({ error: "DEVICE_NOT_REGISTERED" });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const highWater = await client.query("SELECT COALESCE(MAX(id),0)::bigint AS cursor FROM sync_events WHERE organization_id = $1", [request.user.organizationId]);
      const result = await client.query(
        `SELECT e.id, e.event_type, e.entity_id,
           e.payload || jsonb_build_object('message', e.payload->'message' || jsonb_build_object(
             'sender_name', sender.display_name,
             'attachments', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', f.id, 'name', f.original_name, 'size', f.size_bytes, 'mediaType', f.media_type)) FROM message_attachments ma JOIN file_objects f ON f.id = ma.file_id WHERE ma.message_id = m.id), '[]'::jsonb)
           )) AS payload,
           e.created_at
         FROM sync_events e
         JOIN conversation_members cm ON cm.conversation_id = e.conversation_id
           AND cm.user_id = $2 AND cm.left_at IS NULL
         JOIN messages m ON m.id = e.entity_id
         JOIN users sender ON sender.id = m.sender_id
         WHERE e.organization_id = $1 AND e.id > $3
         ORDER BY e.id ASC LIMIT $4`,
        [request.user.organizationId, request.user.sub, parsed.data.cursor, parsed.data.limit]
      );
      const nextCursor = result.rows.length === parsed.data.limit ? result.rows[result.rows.length - 1].id : highWater.rows[0].cursor;
      await client.query(
        "INSERT INTO device_sync_cursors (device_id, last_server_cursor, updated_at) VALUES ($1,$2,now()) ON CONFLICT (device_id) DO UPDATE SET last_server_cursor = GREATEST(device_sync_cursors.last_server_cursor, EXCLUDED.last_server_cursor), updated_at = now()",
        [parsed.data.deviceId, nextCursor]
      );
      await client.query("UPDATE devices SET last_seen_at = now(), last_sync_at = now() WHERE id = $1", [parsed.data.deviceId]);
      await client.query("COMMIT");
      return { events: result.rows, nextCursor: Number(nextCursor), hasMore: result.rows.length === parsed.data.limit };
    } catch (error) {
      await client.query("ROLLBACK");
      request.log.error(error);
      return reply.code(500).send({ error: "SYNC_PULL_FAILED" });
    } finally { client.release(); }
  });
}
