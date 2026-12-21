const DEFAULT_API_BASE = import.meta.env.VITE_API_BASE_URL || "";

export function apiUrl(path: string): string {
  const base = localStorage.getItem("wisam.apiBaseUrl") || DEFAULT_API_BASE;
  if (!base) return path;
  return base.replace(/\/$/, "") + (path.startsWith("/") ? path : "/" + path);
}

export function saveApiBaseUrl(value: string): void {
  const trimmed = value.trim().replace(/\/$/, "");
  if (!trimmed) { localStorage.removeItem("wisam.apiBaseUrl"); return; }
  const parsed = new URL(trimmed);
  const localHost = ["localhost", "127.0.0.1"].includes(parsed.hostname);
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && localHost)) {
    throw new Error("عنوان الخادم يجب أن يستخدم HTTPS، باستثناء خادم التطوير المحلي.");
  }
  localStorage.setItem("wisam.apiBaseUrl", trimmed);
}
