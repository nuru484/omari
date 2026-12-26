"use client";

import type { ReactNode } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/** A picture seen large, with what may be done to it under it. */
export function ImageViewer({
  actions,
  alt,
  onClose,
  src,
  title,
}: {
  actions?: ReactNode;
  alt: string;
  onClose: () => void;
  src: string;
  title: string;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="[overflow-wrap:anywhere]">
            {title}
          </DialogTitle>
          <DialogDescription className="sr-only">
            The picture at its full size.
          </DialogDescription>
        </DialogHeader>
        <div className="grid place-items-center overflow-hidden rounded-control bg-muted">
          {/* eslint-disable-next-line @next/next/no-img-element -- kept by the API at the size it is shown */}
          <img
            src={src}
            alt={alt}
            className="max-h-[60dvh] w-full object-contain"
          />
        </div>
        {actions ? (
          <div className="flex flex-wrap justify-center gap-2">{actions}</div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
