import { createWriteStream } from "node:fs";
import { mkdir, open, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { env } from "./config";

const root = resolve(env.STORAGE_DIR);

// Keys are made here from ids, never from a person's text; this still
// refuses anything that could leave the storage folder.
const KEY = /^[\w-]+(\/[\w-]+)*\/[\w-]+\.[a-z0-9]+$/;

function pathOf(key: string): string {
  const path = resolve(root, key);
  if (!KEY.test(key) || !path.startsWith(root + sep))
    throw new Error(`Not a storage key: ${key}`);
  return path;
}

/**
 * Keeps a private file. Never called inside a database transaction. A key
 * is written once: a replaced document is a new key, and the old file stays.
 *
 * ponytail: files live on this machine's disk. The private R2 bucket and
 * 5-minute presigned links replace this at deployment (build plan 9.0); the
 * two functions keep their shape.
 */
export async function putPrivate(key: string, bytes: Buffer): Promise<void> {
  const path = pathOf(key);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, bytes, { flag: "wx", mode: 0o600 });
}

export const getPrivate = (key: string): Promise<Buffer> =>
  readFile(pathOf(key));

/** Keeps a private file as it comes, so its size is no matter. */
export async function putPrivateStream(
  key: string,
  body: Readable,
): Promise<void> {
  const path = pathOf(key);
  await mkdir(dirname(path), { recursive: true });
  await pipeline(body, createWriteStream(path, { flags: "wx", mode: 0o600 }));
}

/** A private file to be read as it is sent. One that is gone fails here, before anything is. */
export const openPrivate = async (key: string): Promise<Readable> =>
  (await open(pathOf(key))).createReadStream();

/** Removes a private file that was only ever a copy. */
export const dropPrivate = (key: string): Promise<void> =>
  rm(pathOf(key), { force: true });

// What anyone may fetch sits under its own folder, apart from what is private.
const PUBLIC = "public";

/**
 * Keeps a file anyone may read by its address, such as a product picture.
 * The key is random, written once, and never holds a person's text.
 *
 * ponytail: this machine's disk, behind the API. A public R2 prefix behind
 * the CDN replaces it at deployment (build plan 9.0).
 */
export async function putPublic(key: string, bytes: Buffer): Promise<void> {
  const path = pathOf(`${PUBLIC}/${key}`);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, bytes, { flag: "wx", mode: 0o644 });
}

/** The file at a public key, or null when there is none. */
export const getPublic = (key: string): Promise<Buffer | null> =>
  readFile(pathOf(`${PUBLIC}/${key}`)).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  });
