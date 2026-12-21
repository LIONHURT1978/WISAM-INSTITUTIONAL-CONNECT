const DEFAULT_API_BASE = import.meta.env.VITE_API_BASE_URL || "";

function isPrivateLanHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local")) return true;
  const parts = host.split(".");
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part))) return false;
  const octets = parts.map(Number);
  if (octets.some((part) => part < 0 || part > 255)) return false;
  const [a, b] = octets;
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export function apiUrl(path: string): string {
  const base = localStorage.getItem("wisam.apiBaseUrl") || DEFAULT_API_BASE;
  if (!base) return path;
  return base.replace(/\/$/, "") + (path.startsWith("/") ? path : "/" + path);
}

export function saveApiBaseUrl(value: string): void {
  const trimmed = value.trim().replace(/\/$/, "");
  if (!trimmed) { localStorage.removeItem("wisam.apiBaseUrl"); return; }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("أدخل عنواناً صحيحاً مثل http://192.168.1.10:4000");
  }
  const privateLanHost = isPrivateLanHost(parsed.hostname);
  if (parsed.username || parsed.password || parsed.search || parsed.hash || (parsed.pathname !== "/" && parsed.pathname !== "")) {
    throw new Error("أدخل عنوان الخادم فقط دون مسار أو بيانات دخول.");
  }
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && privateLanHost)) {
    throw new Error("يسمح باتصال HTTP داخل الشبكة المحلية الخاصة فقط. استخدم HTTPS لأي عنوان آخر.");
  }
  localStorage.setItem("wisam.apiBaseUrl", trimmed);
}
