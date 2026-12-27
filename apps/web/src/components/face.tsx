import { initials } from "@/components/business/detail";
import { Picture } from "@/components/picture";
import { cn } from "@/lib/utils";

/** A person: their photo, or their initials until they have one. */
export function Face({
  className,
  name,
  photoUrl,
}: {
  className?: string;
  name: string;
  photoUrl: null | string | undefined;
}) {
  const shape = cn("size-10 flex-none rounded-full", className);
  return (
    <Picture
      url={photoUrl}
      className={cn(shape, "object-cover")}
      fallback={
        <span
          aria-hidden
          className={cn(
            "grid place-items-center bg-primary-tint font-medium text-primary-strong",
            shape,
          )}
        >
          {initials(name) || "#"}
        </span>
      }
    />
  );
}
