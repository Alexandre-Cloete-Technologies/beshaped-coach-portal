"use client";

import { useEffect, useRef, useState } from "react";
import { ImagePlus, RefreshCw, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useToast } from "@/lib/toast";
import { useMessages } from "@/lib/i18n/LocaleProvider";
import { PHOTO_POSES, type PhotoPose } from "../lib/fields";
import StoredPhoto from "./StoredPhoto";

const MAX_BYTES = 10 * 1024 * 1024;
const ACCEPT = "image/png,image/jpeg,image/webp";

export type PosePhotos = Record<PhotoPose, File | null>;

export function emptyPosePhotos(): PosePhotos {
  return { front: null, side: null, back: null };
}

/** One photo per pose (front, side, back), so every assessment's photos line up for comparison. */
export default function PhotoSlots({
  photos,
  saved,
  onChange,
  onRemoveSaved,
}: {
  photos: PosePhotos;
  /** Photos the assessment already has (Storage paths); a new file for the same pose replaces it. */
  saved: Partial<Record<PhotoPose, string>>;
  onChange: (pose: PhotoPose, file: File | null) => void;
  onRemoveSaved: (pose: PhotoPose) => void;
}) {
  const copy = useMessages().assessment;
  return (
    <div className="grid max-w-xl grid-cols-3 gap-4">
      {PHOTO_POSES.map(({ key, label }) => (
        <PhotoSlot
          key={key}
          label={copy.poses[key] ?? label}
          file={photos[key]}
          savedPath={saved[key]}
          onChange={(file) => onChange(key, file)}
          // Removing a new file brings the saved photo back; removing that one takes it off the assessment.
          onRemove={() => (photos[key] ? onChange(key, null) : onRemoveSaved(key))}
        />
      ))}
    </div>
  );
}

function PhotoSlot({
  label,
  file,
  savedPath,
  onChange,
  onRemove,
}: {
  label: string;
  file: File | null;
  savedPath?: string;
  onChange: (file: File) => void;
  onRemove: () => void;
}) {
  const toast = useToast();
  const copy = useMessages().assessment;
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const preview = file !== null || savedPath !== undefined;

  const accept = (candidate: File | undefined) => {
    if (!candidate) return;
    if (!ACCEPT.split(",").includes(candidate.type)) {
      toast.error(copy.wrongType);
      return;
    }
    if (candidate.size > MAX_BYTES) {
      toast.error(copy.tooBig(candidate.name));
      return;
    }
    onChange(candidate);
  };

  return (
    <div className="min-w-0">
      <p className="mb-1.5 text-xs font-medium text-muted-foreground">{label}</p>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          accept(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          accept(e.dataTransfer.files?.[0]);
        }}
        className={cn(
          "group relative aspect-[3/4] overflow-hidden rounded-xl border transition-colors",
          preview ? "border-border bg-muted" : "border-dashed",
          !preview && (dragging ? "border-primary bg-primary/5" : "border-border bg-muted/30 hover:border-foreground/20")
        )}
      >
        {preview ? (
          <>
            {file ? (
              <LocalImage file={file} alt={copy.photoAlt(label)} />
            ) : (
              <StoredPhoto path={savedPath!} alt={copy.photoAlt(label)} />
            )}
            <div className="absolute inset-x-0 bottom-0 flex items-center justify-end gap-1.5 bg-gradient-to-t from-black/60 to-transparent p-2 pt-8">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                aria-label={copy.replacePhoto(label)}
                className="flex size-8 items-center justify-center rounded-lg bg-white/90 text-neutral-900 shadow-sm transition-colors hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <RefreshCw className="size-4" />
              </button>
              <button
                type="button"
                onClick={onRemove}
                aria-label={copy.removePhoto(label)}
                className="flex size-8 items-center justify-center rounded-lg bg-white/90 text-neutral-900 shadow-sm transition-colors hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-4" />
              </button>
            </div>
          </>
        ) : (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="flex size-full flex-col items-center justify-center gap-2 p-3 text-center text-muted-foreground transition-colors hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <ImagePlus className="size-6" />
            <span className="text-sm font-medium">{copy.addPhoto}</span>
            <span className="text-xs">{copy.orDrop}</span>
          </button>
        )}
      </div>
    </div>
  );
}

/** Shows a local file; its object URL is released again when the file changes or the preview unmounts. */
function LocalImage({ file, alt }: { file: File; alt: string }) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    if (ref.current) ref.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  // A local preview of a file that isn't uploaded: next/image adds nothing here.
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={ref} alt={alt} className="size-full object-cover" />;
}
