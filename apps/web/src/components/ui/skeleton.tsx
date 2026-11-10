import { cn } from "@/lib/utils";

// A skeleton mirrors the shape of what is coming, so nothing jumps when it
// arrives. The band travels across the block rather than fading it in and
// out, which reads as work in progress rather than as a disabled control.
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn(
        "animate-[shimmer_1.6s_linear_infinite] rounded-control-sm bg-muted bg-[linear-gradient(90deg,var(--muted)_0%,color-mix(in_srgb,var(--foreground)_7%,var(--muted))_50%,var(--muted)_100%)] bg-[length:800px_100%]",
        className,
      )}
      {...props}
    />
  );
}

export { Skeleton };
