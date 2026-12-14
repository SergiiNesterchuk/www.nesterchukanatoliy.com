/**
 * Підписаний токен сесії адмінки (cookie admin_token): payload + HMAC-SHA256 на ADMIN_JWT_SECRET.
 * Web Crypto — працює і в middleware, і в API routes. Без секрету жоден токен не валідний.
 */
export const ADMIN_COOKIE = "admin_token";
export const ADMIN_SESSION_TTL_SECONDS = 60 * 60 * 24; // 24 години

export type AdminRole = "admin" | "manager";
export const ADMIN_ROLES: AdminRole[] = ["admin", "manager"];

export interface AdminSession {
  uid: string;
  role: AdminRole;
  exp: number; // unix seconds
}

/** Сторінки адмінки, доступні менеджеру; решта — лише адміну. */
export const MANAGER_PAGE_PREFIXES = ["/admin/orders"];

export function canManagerOpenPage(pathname: string): boolean {
  return MANAGER_PAGE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

const encoder = new TextEncoder();

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64url(value: string): Uint8Array<ArrayBuffer> {
  const b64 = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  const binary = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function hmacKey(): Promise<CryptoKey | null> {
  const secret = (process.env.ADMIN_JWT_SECRET || "").trim();
  if (!secret) return null;
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function createAdminSessionToken(uid: string, role: AdminRole): Promise<string> {
  const key = await hmacKey();
  if (!key) throw new Error("ADMIN_JWT_SECRET is not set");
  const session: AdminSession = { uid, role, exp: Math.floor(Date.now() / 1000) + ADMIN_SESSION_TTL_SECONDS };
  const payload = base64url(encoder.encode(JSON.stringify(session)));
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(payload)));
  return `${payload}.${base64url(signature)}`;
}

/** Перевірити підпис і термін дії. Повертає сесію або null. */
export async function verifyAdminSessionToken(token: string | undefined | null): Promise<AdminSession | null> {
  if (!token) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return null;

  try {
    const key = await hmacKey();
    if (!key) return null;
    const valid = await crypto.subtle.verify("HMAC", key, fromBase64url(signature), encoder.encode(payload));
    if (!valid) return null;

    const session = JSON.parse(new TextDecoder().decode(fromBase64url(payload))) as AdminSession;
    if (typeof session.uid !== "string" || !ADMIN_ROLES.includes(session.role)) return null;
    if (typeof session.exp !== "number" || session.exp < Date.now() / 1000) return null;
    return session;
  } catch {
    return null;
  }
}
