import { createHash, randomBytes, scrypt, timingSafeEqual } from "crypto";
import { promisify } from "util";

const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;
const KEY_LENGTH = 64;

export const MIN_PASSWORD_LENGTH = 8;

/** Хеш пароля з сіллю: scrypt$<salt hex>$<hash hex>. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, KEY_LENGTH);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

/**
 * Перевірити пароль. Старі хеші (sha256 без солі) теж приймаються —
 * needsRehash підказує, що хеш варто оновити до scrypt.
 */
export async function verifyPassword(password: string, stored: string): Promise<{ ok: boolean; needsRehash: boolean }> {
  if (stored.startsWith("scrypt$")) {
    const [, saltHex, hashHex] = stored.split("$");
    if (!saltHex || !hashHex) return { ok: false, needsRehash: false };
    const expected = Buffer.from(hashHex, "hex");
    const actual = await scryptAsync(password, Buffer.from(saltHex, "hex"), expected.length);
    return { ok: actual.length === expected.length && timingSafeEqual(actual, expected), needsRehash: false };
  }

  const legacy = Buffer.from(createHash("sha256").update(password).digest("hex"));
  const expected = Buffer.from(stored);
  const ok = legacy.length === expected.length && timingSafeEqual(legacy, expected);
  return { ok, needsRehash: ok };
}
