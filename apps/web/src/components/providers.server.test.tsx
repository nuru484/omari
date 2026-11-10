// @vitest-environment node
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Providers } from "./providers";

// The server's HTML is where the CSP reads the nonce; on the client
// next-themes leaves it blank, as browsers hide it.
describe("Providers on the server", () => {
  it("stamps the theme's first-paint script with the nonce", () => {
    const html = renderToString(
      <Providers nonce="n0nce">
        <p>page</p>
      </Providers>,
    );
    expect(html).toMatch(/<script nonce="n0nce">/);
  });
});
