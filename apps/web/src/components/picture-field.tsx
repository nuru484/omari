"use client";

import { Camera, Check, ImageUp, Loader2, Trash2 } from "lucide-react";
import dynamic from "next/dynamic";
import type { CropperProps } from "react-easy-crop";
import {
  type ComponentType,
  type DragEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import {
  type CallError,
  ChangeError,
  ConfirmButton,
} from "@/components/business/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ImageViewer } from "@/components/ui/image-viewer";
import { Skeleton } from "@/components/ui/skeleton";
import { Slider } from "@/components/ui/slider";
import {
  type Area,
  cutSquare,
  PICTURE_ACCEPT,
  refusePicture,
} from "@/lib/picture";
import { cn } from "@/lib/utils";

// Fetched when a picture is first chosen: most visits never crop one.
const Cropper = dynamic<Partial<CropperProps>>(
  () =>
    import("react-easy-crop") as Promise<{
      default: ComponentType<Partial<CropperProps>>;
    }>,
  {
    loading: () => <Skeleton className="absolute inset-0" />,
    ssr: false,
  },
);

type Stage = "framing" | "saved" | "sending";

/**
 * Frames a chosen picture before it is sent: drag and zoom, with what will
 * be kept shown at the size people see it. It stays open while the picture
 * goes and when that fails, so a try is never lost.
 */
function Frame({
  keep,
  noun,
  onClose,
  onSend,
  quiet,
  round,
  url,
}: {
  keep: "jpeg" | "png";
  noun: string;
  onClose: () => void;
  onSend: (file: File) => Promise<CallError>;
  quiet: boolean;
  round: boolean;
  url: string;
}) {
  const logo = keep === "png";
  const [at, setAt] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [share, setShare] = useState<Area>();
  const [pixels, setPixels] = useState<Area>();
  const [stage, setStage] = useState<Stage>("framing");
  const [error, setError] = useState<CallError>();
  const [problem, setProblem] = useState<string>();
  const send = async () => {
    if (!pixels) return;
    setStage("sending");
    setError(undefined);
    setProblem(undefined);
    let file: File;
    try {
      file = await cutSquare(url, pixels, keep);
    } catch (caught) {
      setProblem(
        caught instanceof Error ? caught.message : "Try another picture.",
      );
      setStage("framing");
      return;
    }
    const failed = await onSend(file);
    if (failed) {
      setError(failed);
      setStage("framing");
      return;
    }
    if (quiet) {
      onClose();
      return;
    }
    setStage("saved");
    toast.success(`${noun.charAt(0).toUpperCase()}${noun.slice(1)} saved`);
    setTimeout(onClose, 700);
  };
  // Percentages of the picture, turned into how large and where to draw it.
  const preview = (size: number) =>
    share ? (
      <span
        className={cn(
          "relative block flex-none overflow-hidden border bg-white",
          round ? "rounded-full" : "rounded-control",
        )}
        style={{ height: size, width: size }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- a file on this device */}
        <img
          src={url}
          alt=""
          className="absolute max-w-none"
          style={{
            height: `${String(10_000 / share.height)}%`,
            left: `${String((-share.x * 100) / share.width)}%`,
            top: `${String((-share.y * 100) / share.height)}%`,
            width: `${String(10_000 / share.width)}%`,
          }}
        />
      </span>
    ) : (
      <Skeleton
        className={cn("flex-none", round && "rounded-full")}
        style={{ height: size, width: size }}
      />
    );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && stage === "framing") onClose();
      }}
    >
      <DialogContent
        className="sm:max-w-md"
        aria-busy={stage === "sending" || undefined}
      >
        <DialogHeader>
          <DialogTitle>Position the {noun}</DialogTitle>
          <DialogDescription>
            Drag to move it and slide to zoom. The preview is what will be
            saved.
          </DialogDescription>
        </DialogHeader>
        <div
          className={cn(
            "relative mx-auto aspect-square w-full max-w-80 overflow-hidden rounded-control bg-muted",
            stage !== "framing" && "pointer-events-none",
          )}
        >
          <Cropper
            image={url}
            crop={at}
            zoom={zoom}
            minZoom={logo ? 0.5 : 1}
            maxZoom={3}
            aspect={1}
            restrictPosition={!logo}
            objectFit="contain"
            cropShape={round ? "round" : "rect"}
            showGrid={false}
            onCropChange={setAt}
            onZoomChange={setZoom}
            onCropAreaChange={(percent, area) => {
              setShare(percent);
              setPixels(area);
            }}
          />
          {stage === "framing" ? null : (
            <div className="absolute inset-0 grid place-items-center bg-black/55 text-white">
              <p
                role="status"
                className="flex items-center gap-2 text-sm font-medium"
              >
                {stage === "sending" ? (
                  <Loader2
                    aria-hidden
                    className="size-5 motion-safe:animate-spin"
                  />
                ) : (
                  <Check aria-hidden className="size-5" />
                )}
                {stage === "sending" ? "Uploading" : "Saved"}
              </p>
            </div>
          )}
        </div>
        <div className="flex items-center gap-4">
          {preview(64)}
          {preview(36)}
          <label className="type-help flex min-w-0 flex-1 items-center gap-3">
            <span>Zoom</span>
            <Slider
              aria-label="Zoom"
              min={logo ? 0.5 : 1}
              max={3}
              step={0.05}
              value={[zoom]}
              disabled={stage !== "framing"}
              onValueChange={(value) => {
                const next = Array.isArray(value)
                  ? (value as number[])[0]
                  : (value as number);
                if (next !== undefined) setZoom(next);
              }}
            />
          </label>
        </div>
        {problem ? (
          <Alert variant="destructive">
            <AlertDescription>{problem}</AlertDescription>
          </Alert>
        ) : null}
        <ChangeError error={error} />
        <DialogFooter>
          <Button
            variant="outline"
            disabled={stage !== "framing"}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            disabled={stage !== "framing" || !pixels}
            onClick={() => {
              void send();
            }}
          >
            {stage === "sending" ? (
              <Loader2 aria-hidden className="motion-safe:animate-spin" />
            ) : null}
            {stage === "sending"
              ? "Uploading"
              : quiet
                ? `Use this ${noun}`
                : `Save the ${noun}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The one way a picture is set anywhere: choose it or drop it, frame it
 * with a preview, watch it go, and be told it is saved. `picture` is what
 * stands there now; the caller says where the file goes.
 */
export function PictureField({
  align = "start",
  children,
  has,
  help = "JPG, PNG or WebP.",
  keep = "jpeg",
  noun,
  onRemove,
  onSend,
  quiet = false,
  removeAsk,
  round = false,
  src,
}: {
  align?: "center" | "start";
  /** The picture now, or what stands in for it. */
  children: ReactNode;
  /** Whether there is a picture to change or take away. */
  has: boolean;
  help?: string;
  /** A logo keeps its clear parts as a PNG. */
  keep?: "jpeg" | "png";
  /** What it is, after "the": "logo", "photo". */
  noun: string;
  onRemove: () => Promise<CallError>;
  onSend: (file: File) => Promise<CallError>;
  /** It is only held for now, with a form still to be sent: nothing is said to be saved. */
  quiet?: boolean;
  /** What taking it away will mean, in a sentence. */
  removeAsk: string;
  round?: boolean;
  /** The picture's own address, to see it large; none while there is none. */
  src?: null | string | undefined;
}) {
  const [viewing, setViewing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState<string>();
  const [over, setOver] = useState(false);
  const [problem, setProblem] = useState<string>();
  // The file is held in memory until its address is given back.
  useEffect(
    () =>
      url
        ? () => {
            URL.revokeObjectURL(url);
          }
        : undefined,
    [url],
  );
  const take = (file: File | undefined) => {
    if (!file) return;
    const refused = refusePicture(file);
    setProblem(refused ?? undefined);
    if (!refused) setUrl(URL.createObjectURL(file));
  };
  const choose = () => input.current?.click();
  const remove = has ? (
    <ConfirmButton
      variant="destructive-outline"
      size="sm"
      title={`Remove the ${noun}?`}
      ask={removeAsk}
      confirmLabel={`Remove the ${noun}`}
      onConfirm={async () => {
        const failed = await onRemove();
        if (!failed && !quiet)
          toast.success(
            `${noun.charAt(0).toUpperCase()}${noun.slice(1)} removed`,
          );
        return failed;
      }}
    >
      <Trash2 aria-hidden />
      Remove
    </ConfirmButton>
  ) : null;
  const centred = align === "center";
  return (
    <div
      className={cn(
        "flex gap-4 rounded-control border border-dashed border-transparent transition-surface",
        centred
          ? "flex-col items-center text-center"
          : "flex-col items-start min-[420px]:flex-row min-[420px]:items-center",
        over && "border-primary bg-primary-tint",
      )}
      onDragOver={(event: DragEvent) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setOver(false);
      }}
      onDrop={(event: DragEvent) => {
        event.preventDefault();
        setOver(false);
        take(event.dataTransfer.files[0]);
      }}
    >
      <div className="relative flex-none">
        <button
          type="button"
          aria-label={src ? `See the ${noun} large` : `Add a ${noun}`}
          onClick={
            src
              ? () => {
                  setViewing(true);
                }
              : choose
          }
          className={cn(
            "block outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
            src ? "cursor-zoom-in" : "cursor-pointer",
            round ? "rounded-full" : "rounded-control",
          )}
        >
          {children}
        </button>
        <button
          type="button"
          aria-label={has ? `Change the ${noun}` : `Add a ${noun}`}
          onClick={choose}
          className="absolute -right-1 -bottom-1 grid size-8 cursor-pointer place-items-center rounded-full border-2 border-card bg-primary text-primary-foreground outline-none hover:bg-primary-hover focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Camera aria-hidden className="size-4" />
        </button>
      </div>
      <div className={cn("grid gap-2", centred && "justify-items-center")}>
        <div
          className={cn("flex flex-wrap gap-2", centred && "justify-center")}
        >
          <input
            ref={input}
            type="file"
            accept={PICTURE_ACCEPT}
            className="sr-only"
            tabIndex={-1}
            aria-label={`Choose a ${noun}`}
            onChange={(event) => {
              take(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          <Button variant="outline" size="sm" onClick={choose}>
            <ImageUp aria-hidden />
            {has ? `Change ${noun}` : `Upload ${noun}`}
          </Button>
          {remove}
        </div>
        {problem ? (
          <p role="alert" className="type-help text-destructive">
            {problem}
          </p>
        ) : (
          <p className="type-help">{help}</p>
        )}
      </div>
      {viewing && src ? (
        <ImageViewer
          src={src}
          alt=""
          title={`The ${noun}`}
          onClose={() => {
            setViewing(false);
          }}
          actions={
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setViewing(false);
                  choose();
                }}
              >
                <ImageUp aria-hidden />
                Change {noun}
              </Button>
              {remove}
            </>
          }
        />
      ) : null}
      {url ? (
        <Frame
          key={url}
          url={url}
          keep={keep}
          noun={noun}
          quiet={quiet}
          round={round}
          onSend={onSend}
          onClose={() => {
            setUrl(undefined);
          }}
        />
      ) : null}
    </div>
  );
}
