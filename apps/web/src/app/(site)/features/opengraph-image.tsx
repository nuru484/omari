import { OG_SIZE, shareCard } from "@/lib/og";
import { PAGES } from "@/lib/site";

export const alt = PAGES["/features"].card;
export const contentType = "image/png";
export const size = OG_SIZE;

export default function Image() {
  return shareCard("/features");
}
