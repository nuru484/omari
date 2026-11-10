import * as Crypto from "expo-crypto";

// packages/core draws its random values from the Web Crypto global, which
// the phone's engine does not provide. Imported first by the root layout.
const scope = globalThis as { crypto?: { getRandomValues?: unknown } };
if (typeof scope.crypto?.getRandomValues !== "function")
  scope.crypto = { ...scope.crypto, getRandomValues: Crypto.getRandomValues };
