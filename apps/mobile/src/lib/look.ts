import * as SecureStore from "expo-secure-store";

/*
 * Light or dark, as chosen on this phone. Every style is made once, as the
 * app starts, so the choice is read before any of them, and changing it
 * starts the app again.
 *
 * ponytail: no "same as the phone": the installed builds are made light, so
 * the phone's own theme cannot be read. userInterfaceStyle "automatic" in
 * app.config.js, and a new build, would let it be offered.
 */
export type Look = "dark" | "light";
const ITEM = "omari.look";

function read(): Look {
  try {
    return SecureStore.getItem(ITEM) === "dark" ? "dark" : "light";
  } catch {
    // A phone that cannot say opens as it always has.
    return "light";
  }
}
/** What this run of the app is drawn in. */
export const look: Look = read();

export const keepLook = (next: Look): Promise<void> =>
  SecureStore.setItemAsync(ITEM, next);
