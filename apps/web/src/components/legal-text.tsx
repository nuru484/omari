import { legalBlocks } from "@omari/core";

/**
 * A legal text as plain words: headings, paragraphs and lists, in the
 * format operators publish (packages/core legal). Nothing in the text is
 * treated as markup.
 */
export function LegalText({ body }: { body: string }) {
  return (
    <div className="grid gap-3 [overflow-wrap:anywhere]">
      {legalBlocks(body).map((block, index) =>
        block.type === "heading" ? (
          <h2 key={index} className="type-section-title mt-3">
            {block.text}
          </h2>
        ) : block.type === "subheading" ? (
          <h3 key={index} className="type-body mt-1 font-semibold">
            {block.text}
          </h3>
        ) : block.type === "list" ? (
          <ul key={index} className="type-body grid list-disc gap-1 pl-5">
            {block.items.map((item, at) => (
              <li key={at}>{item}</li>
            ))}
          </ul>
        ) : (
          <p key={index} className="type-body">
            {block.text}
          </p>
        ),
      )}
    </div>
  );
}
