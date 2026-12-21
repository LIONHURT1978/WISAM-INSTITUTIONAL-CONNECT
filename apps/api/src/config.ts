import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_HOST: z.string().default("127.0.0.1"),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.string().url(),
  BOOTSTRAP_SETUP_SECRET: z.string().min(32),
  ACCESS_TOKEN_SECRET: z.string().min(32),
  FILE_STORAGE_DIR: z.string().min(1).default("./storage/files"),
  CORS_ORIGINS: z.string().default("http://localhost:5173,http://127.0.0.1:5173,tauri://localhost,http://tauri.localhost")
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment configuration:", parsed.error.flatten().fieldErrors);
  throw new Error("API configuration is invalid. Check .env.example and your local .env.");
}

export const config = parsed.data;