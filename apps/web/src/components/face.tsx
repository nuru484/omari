import { initials } from "@/components/business/detail";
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
  return photoUrl ? (
    // Kept by the API at the size it is shown; nothing for next/image to do.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/api/v1${photoUrl}`}
      alt=""
      className={cn(shape, "object-cover")}
    />
  ) : (
    <span
      aria-hidden
      className={cn(
        "grid place-items-center bg-primary-tint font-medium text-primary-strong",
        shape,
      )}
    >
      {initials(name) || "#"}
    </span>
  );
}
