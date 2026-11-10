import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import { env } from "./config";

// One key today. A new key is added under a new version and old values keep
// opening under the version they carry.
const KEYS: Record<string, Buffer> = {
  v1: Buffer.from(env.FIELD_ENCRYPTION_KEY, "base64"),
};
const CURRENT = "v1";

const b64 = (bytes: Buffer) => bytes.toString("base64url");

/**
 * Seals one field with AES-256-GCM (design 6.13). `context` names the row
 * the value belongs to, such as the business id: a sealed value copied to
 * another row does not open there.
 */
export function sealField(plain: string, context: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", KEYS[CURRENT] ?? "", iv);
  cipher.setAAD(Buffer.from(context));
  const sealed = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [CURRENT, b64(iv), b64(sealed), b64(cipher.getAuthTag())].join(".");
}

/** Opens a sealed field. Throws when it was altered, moved or sealed with an unknown key. */
export function openField(sealed: string, context: string): string {
  const [version, iv, body, tag] = sealed.split(".");
  const key = KEYS[version ?? ""];
  if (!key || !iv || !body || !tag) throw new Error("Unreadable sealed field");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(iv, "base64url"),
  );
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(body, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}
