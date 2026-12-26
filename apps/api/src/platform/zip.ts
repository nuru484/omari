import { crc32, deflateRawSync } from "node:zlib";

/**
 * A ZIP of a few text files, as every phone and computer opens it. Names
 * are ours and plain, so there is nothing here about folders or odd letters.
 *
 * ponytail: held whole in memory and under 4 GB; stream it when one
 * business's records no longer fit.
 */
export function zipOf(
  files: readonly { name: string; text: string }[],
): Buffer {
  const parts: Buffer[] = [];
  const index: Buffer[] = [];
  let at = 0;
  for (const { name, text } of files) {
    const body = Buffer.from(text, "utf8");
    const packed = deflateRawSync(body);
    const title = Buffer.from(name, "utf8");
    // What the local header and the index both say of a file.
    const about = Buffer.alloc(26);
    about.writeUInt16LE(20, 0);
    about.writeUInt16LE(0x0800, 2);
    about.writeUInt16LE(8, 4);
    about.writeUInt16LE(0x0021, 8);
    about.writeUInt32LE(crc32(body), 10);
    about.writeUInt32LE(packed.length, 14);
    about.writeUInt32LE(body.length, 18);
    about.writeUInt16LE(title.length, 22);
    const local = Buffer.concat([
      Buffer.from([0x50, 0x4b, 3, 4]),
      about,
      title,
      packed,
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
    parts.push(local);
    at += local.length;
  }
  const directory = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, directory, end]);
}
