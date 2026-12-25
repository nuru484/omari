import { type ReactNode, ViewTransition } from "react";

/** Every page of the site leaves and arrives; the menu above stays put. */
export default function SiteTemplate({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter="page-in" exit="page-out" default="none">
      <div>{children}</div>
    </ViewTransition>
  );
}
