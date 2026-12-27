"use client";

import { type ComponentProps, type ReactNode, useState } from "react";

/**
 * A picture the API keeps, or what stands in for it: where there is none,
 * and where it does not load, so nobody meets a broken picture.
 */
export function Picture({
  alt = "",
  fallback,
  url,
  ...props
}: Omit<ComponentProps<"img">, "onError" | "ref" | "src"> & {
  fallback: ReactNode;
  url: null | string | undefined;
}) {
  const [failed, setFailed] = useState<string>();
  if (!url || failed === url) return fallback;
  return (
    // Kept by the API at the size it is shown; nothing for next/image to do.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      {...props}
      alt={alt}
      src={`/api/v1${url}`}
      // It may have failed before this page could listen for it.
      ref={(image) => {
        if (image?.complete && image.naturalWidth === 0 && image.currentSrc)
          setFailed(url);
      }}
      onError={() => {
        setFailed(url);
      }}
    />
  );
}
