import type { Response } from "express";
import type { ReadStream } from "node:fs";

import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { crc32, createDeflateRaw } from "node:zlib";

/** Adds text to the end of one file of a ZIP. */
export type Write = (text: string) => Promise<void>;

/** A finished ZIP, to be sent once: what it was made from goes when the body closes. */
export interface ZipFile {
  body: Readable;
  length: number;
}

/** One file of the ZIP while it is written: packed to disk as it comes. */
function spool(path: string) {
  const deflate = createDeflateRaw();
  const packed = createWriteStream(path);
  const done = pipeline(deflate, packed);
  // Heard by `end`; one that fails before anybody asks must not end the process.
  done.catch(() => undefined);
  let crc = 0;
  let size = 0;
  return {
    destroy: () => deflate.destroy(),
    end: async () => {
      deflate.end();
      await done;
      return { crc, packed: packed.bytesWritten, size };
    },
    write: (text: string) => {
      const bytes = Buffer.from(text, "utf8");
      crc = crc32(bytes, crc);
      size += bytes.length;
      return new Promise<void>((resolve, reject) => {
        deflate.write(bytes, (error) => {
          if (error) reject(error);
          else resolve();
        });
      });
    },
  };
}

/**
 * A ZIP of a few text files, as every phone and computer opens it. `fill`
 * opens each file by name, in the order they are to stand, and may write to
 * several at once. Each is packed to disk as it is written, so the size of
 * a business's records is never held in memory. Names are ours and plain,
 * so there is nothing here about folders or odd letters.
 *
 * ponytail: under 4 GB, where the format changes; past it this throws.
 */
export async function zipOf(
  fill: (open: (name: string) => Write) => Promise<void>,
): Promise<ZipFile> {
  const folder = await mkdtemp(join(tmpdir(), "omari-zip-"));
  const clear = () => rm(folder, { force: true, recursive: true });
  const files: { file: ReturnType<typeof spool>; name: string }[] = [];
  const pathOf = (at: number) => join(folder, String(at));
  try {
    await fill((name) => {
      const file = spool(pathOf(files.length));
      files.push({ file, name });
      return file.write;
    });
    const parts: (() => ReadStream)[] = [];
    const heads: Buffer[] = [];
    const index: Buffer[] = [];
    let at = 0;
    for (const [n, { file, name }] of files.entries()) {
      const { crc, packed, size } = await file.end();
      const title = Buffer.from(name, "utf8");
      // What the local header and the index both say of a file.
      const about = Buffer.alloc(26);
      about.writeUInt16LE(20, 0);
      about.writeUInt16LE(0x0800, 2);
      about.writeUInt16LE(8, 4);
      about.writeUInt16LE(0x0021, 8);
      about.writeUInt32LE(crc, 10);
      about.writeUInt32LE(packed, 14);
      about.writeUInt32LE(size, 18);
      about.writeUInt16LE(title.length, 22);
      const head = Buffer.concat([
        Buffer.from([0x50, 0x4b, 3, 4]),
        about,
        title,
      ]);
      const tail = Buffer.alloc(14);
      tail.writeUInt32LE(at, 10);
      index.push(
        Buffer.concat([
          Buffer.from([0x50, 0x4b, 1, 2, 20, 0]),
          about,
          tail,
          title,
        ]),
      );
      heads.push(head);
      parts.push(() => createReadStream(pathOf(n)));
      at += head.length + packed;
    }
    const directory = Buffer.concat(index);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(files.length, 8);
    end.writeUInt16LE(files.length, 10);
    end.writeUInt32LE(directory.length, 12);
    end.writeUInt32LE(at, 16);
    const body = Readable.from(
      (async function* () {
        for (const [n, part] of parts.entries()) {
          yield heads[n];
          yield* part();
        }
        yield directory;
        yield end;
      })(),
      { objectMode: false },
    );
    body.once("close", () => void clear());
    return { body, length: at + directory.length + end.length };
  } catch (error) {
    for (const { file } of files) file.destroy();
    await clear();
    throw error;
  }
}

/** Sends a finished ZIP to be kept as a file. Someone who stops the download is no fault of ours. */
export async function sendZip(
  res: Response,
  zip: ZipFile,
  { name, type = "application/zip" }: { name: string; type?: string },
): Promise<void> {
  res
    .type(type)
    .set("Content-Disposition", `attachment; filename="${name}"`)
    .set("Content-Length", String(zip.length))
    .set("Cache-Control", "no-store");
  await pipeline(zip.body, res).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code !== "ERR_STREAM_PREMATURE_CLOSE")
      throw error;
  });
}
