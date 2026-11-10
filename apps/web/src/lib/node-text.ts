import { isValidElement, type ReactNode } from "react";

// The words a node reads as. A value drawn away from the record it belongs
// to is cut at one line, so the whole of it has to stay reachable on the
// element itself; this is what a `title` is given where the value arrives
// as a node rather than a string. Anything that draws no words (an icon, a
// boolean, an empty slot) contributes nothing.
export function nodeText(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean")
    return "";
  if (typeof node === "string") return node;
  if (typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join("");
  if (isValidElement<{ children?: ReactNode }>(node))
    return nodeText(node.props.children);
  return "";
}
