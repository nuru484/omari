import { readStop } from "@/lib/pay-api";
import {
  htmlResponse,
  notFoundPage,
  stopPage,
  troublePage,
} from "@/lib/pay-html";

/**
 * A customer's stop link opens here (design 7.18): plain HTML with no
 * script. Opening it changes nothing; stopping is the press of a button.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  try {
    const view = await readStop(token);
    if (!view) return htmlResponse(notFoundPage("stop"), 404);
    return htmlResponse(stopPage(token, view));
  } catch {
    return htmlResponse(troublePage(`/stop/${token}`), 502);
  }
}
