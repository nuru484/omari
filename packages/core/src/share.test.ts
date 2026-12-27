import { expect, test } from "vitest";

import { SHARE_CHANNELS } from "./share";

const link = "https://omari.test/r/abc?x=1&y=2";
const words = "Pay Ama & Sons #1 by mobile money";

test("every channel carries the whole link, whatever is in it or the words", () => {
  for (const { href, label } of SHARE_CHANNELS) {
    const opened = href(link, words, "Pay #1 & go");
    expect(decodeURIComponent(opened), label).toContain(link);
    // Unescaped, an "&" or "#" would cut the message short.
    expect(opened, label).not.toContain("&y=2");
    expect(opened, label).not.toContain("#");
  }
});
