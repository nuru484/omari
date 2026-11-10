"use client";

import {
  CircleCheckIcon,
  CircleXIcon,
  InfoIcon,
  Loader2Icon,
  TriangleAlertIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import { Toaster as Sonner, type ToasterProps } from "sonner";

import { useBelowMd } from "@/hooks/use-below";

// A toast is an aside, so it sits out of the way: bottom right on a desktop
// and under the app bar on a phone, where the bottom of the screen belongs
// to the tab bar. Colour comes from our own classes rather than the
// library's custom properties, because those are resolved against its
// stylesheet and a theme swap can leave the text and the ground the same
// value. Every grade reads the same way: the card surface washed in the
// grade's tint, a hairline in the grade's ink, and an icon in that ink that
// says what happened before a word is read. A failure is the only grade
// that stays until it is dismissed.
const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme();
  const isPhone = useBelowMd();

  return (
    <Sonner
      theme={theme as NonNullable<ToasterProps["theme"]>}
      className="toaster group"
      closeButton
      icons={{
        error: <CircleXIcon className="size-4.5 text-destructive" />,
        info: <InfoIcon className="size-4.5 text-primary-strong" />,
        loading: (
          <Loader2Icon className="size-4.5 text-muted-foreground motion-safe:animate-spin" />
        ),
        success: <CircleCheckIcon className="size-4.5 text-success" />,
        warning: <TriangleAlertIcon className="size-4.5 text-warning" />,
      }}
      toastOptions={{
        classNames: {
          closeButton:
            "border-border bg-card text-muted-foreground hover:bg-surface-sunken hover:text-foreground",
          description: "min-w-0 [overflow-wrap:anywhere] text-muted-foreground",
          icon: "self-start",
          title: "min-w-0 font-medium [overflow-wrap:anywhere] text-foreground",
          toast:
            "group gap-3 rounded-control border border-border bg-card px-4 py-3.5 text-foreground shadow-floating data-[type=error]:border-destructive/40 data-[type=error]:bg-destructive-tint data-[type=info]:border-primary/30 data-[type=info]:bg-primary-tint data-[type=success]:border-success/40 data-[type=success]:bg-success-tint data-[type=warning]:border-warning/40 data-[type=warning]:bg-warning-tint",
        },
      }}
      {...props}
      position={isPhone ? "top-center" : "bottom-right"}
    />
  );
};

export { Toaster };
