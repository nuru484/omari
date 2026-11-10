import { argon2, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const derive = promisify(argon2);

// OWASP's minimum for argon2id: 19 MiB, 2 passes, 1 lane. Raise memory when
// the production host's cost is measured; old hashes keep verifying because
// each stores its own parameters.
const PARAMETERS = { memory: 19_456, parallelism: 1, passes: 2 };
const TAG_LENGTH = 32;

const b64 = (bytes: Buffer) => bytes.toString("base64").replace(/=+$/, "");

/** argon2id in PHC string format. */
export async function hashPassword(password: string): Promise<string> {
  const nonce = randomBytes(16);
  const tag = await derive("argon2id", {
    ...PARAMETERS,
    message: password,
    nonce,
    tagLength: TAG_LENGTH,
  });
  const { memory, parallelism, passes } = PARAMETERS;
  return `$argon2id$v=19$m=${String(memory)},t=${String(passes)},p=${String(parallelism)}$${b64(nonce)}$${b64(tag)}`;
}

const PHC = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([\w+/]+)\$([\w+/]+)$/;

export async function verifyPassword(
  password: string,
  hash: string,
): Promise<boolean> {
  const match = PHC.exec(hash);
  if (!match) return false;
  const [, memory, passes, parallelism, nonce, tag] = match;
  const expected = Buffer.from(tag ?? "", "base64");
  const actual = await derive("argon2id", {
    memory: Number(memory),
    message: password,
    nonce: Buffer.from(nonce ?? "", "base64"),
    parallelism: Number(parallelism),
    passes: Number(passes),
    tagLength: expected.length,
  });
  return timingSafeEqual(actual, expected);
}

let decoy: Promise<string> | undefined;

/** Spends the time a real check would, so an unknown number looks like a wrong password. */
export async function verifyAgainstNothing(password: string): Promise<false> {
  decoy ??= hashPassword(randomBytes(16).toString("hex"));
  await verifyPassword(password, await decoy);
  return false;
}
