import { Money } from "@omari/core";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { createDemoShop } from "../src/dev/demo-shop";
import { opsDb } from "../src/platform/db";

/*
 * Local only. Makes a fresh demo shop with one phone and one stocked product,
 * and hands the phone its token through apps/mobile/.env, which the
 * development build reads. Each run makes a new shop: old ones stay.
 */
if (process.env.NODE_ENV === "production")
  throw new Error("The demo seed never runs in production");

const shop = await createDemoShop(opsDb);
const file = fileURLToPath(new URL("../../mobile/.env", import.meta.url));
const KEY = "EXPO_PUBLIC_DEV_DEVICE_TOKEN";
let current = "";
try {
  current = readFileSync(file, "utf8");
} catch {
  // No .env yet.
}
const kept = current
  .split("\n")
  .filter((line) => line && !line.startsWith(KEY));
writeFileSync(file, [...kept, `${KEY}=${shop.deviceToken}`, ""].join("\n"));

process.stdout.write(
  [
    "Demo shop ready: Adwoa's Provisions, Main shop, phone K7.",
    `Product: Milo 400g at ${Money.format(Money.of(4500n))}, 20 in stock.`,
    `Business id: ${shop.businessId}`,
    "The phone's token is in apps/mobile/.env. Restart the bundler to pick it up.",
    "",
  ].join("\n"),
);
await opsDb.$disconnect();
