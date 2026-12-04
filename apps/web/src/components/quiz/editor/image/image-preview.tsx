"use client";

import { ImageIcon, Loader2, Trash2 } from "lucide-react";
import Image from "next/image";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { useImageDropTarget } from "@/hooks/use-image-drag";
import { cn } from "@/lib/utils";

import { ImageDialog } from "./image-dialog";
import type { ImageState } from "./image-dialog";

export interface ImagePreviewProps {
  image: string | null | undefined;
  imageUrl: string | null | undefined;
  imageUploadId: string | null | undefined;
  imageWidth?: number | null;
  imageHeight?: number | null;
  onImageChange: (state: ImageState) => void;
  onUpload: (file: File) => Promise<void>;
  onFileDrop?: (file: File) => void;
  disabled?: boolean;
  isUploading?: boolean;
  size?: "small" | "medium";
  className?: string;
  onDialogOpenChange?: (open: boolean) => void;
}

const RENDERED_HEIGHTS = {
  small: 96,
  medium: 160,
};

export function ImagePreview({
  image,
  imageUrl,
  imageUploadId,
  imageWidth,
  imageHeight,
  onImageChange,
  onUpload,
  onFileDrop,
  disabled = false,
  isUploading = false,
  size = "medium",
  className,
  onDialogOpenChange,
}: ImagePreviewProps) {
  const [dialogOpen, setDialogOpen] = useState(false);

  const { isDragOver, elementRef } = useImageDropTarget((file) => {
    onFileDrop?.(file);
  }, disabled || isUploading);

  if (image == null || image === "") {
    return null;
  }

  function handleDialogOpenChange(open: boolean) {
    setDialogOpen(open);
    onDialogOpenChange?.(open);
  }

  const handleOpenDialog = () => {
    if (!disabled && !isUploading) {
      handleDialogOpenChange(true);
    }
  };

  const heightClass = size === "small" ? "max-h-24" : "max-h-40";
  const targetHeight = RENDERED_HEIGHTS[size];

  const targetWidth =
    imageWidth !== null &&
    imageWidth !== undefined &&
    imageHeight !== null &&
    imageHeight !== undefined
      ? Math.round((imageWidth / imageHeight) * targetHeight)
      : undefined;

  const canUseNextImage =
    imageUploadId !== null &&
    imageUploadId !== undefined &&
    imageUploadId !== "" &&
    typeof imageWidth === "number" &&
    typeof imageHeight === "number" &&
    targetWidth !== undefined;

  return (
    <>
      {/* The hover overlay and the delete button are siblings of the preview
          button: no interactive element nests in another, and both stay
          aligned with the image. */}
      <div className="group/preview relative inline-flex max-w-full">
        <div
          ref={elementRef}
          role="button"
          tabIndex={disabled || isUploading ? -1 : 0}
          onClick={handleOpenDialog}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              handleOpenDialog();
            }
          }}
          className={cn(
            "focus-visible:ring-ring bg-muted/35 relative inline-flex w-auto max-w-full cursor-pointer items-center justify-center overflow-hidden rounded-lg border bg-[linear-gradient(to_right,color-mix(in_oklab,var(--border)_45%,transparent)_1px,transparent_1px),linear-gradient(to_bottom,color-mix(in_oklab,var(--border)_45%,transparent)_1px,transparent_1px)] bg-[size:12px_12px] transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent focus-visible:outline-none",
            heightClass,
            isDragOver
              ? "border-primary bg-primary/10 ring-primary/50 ring-2"
              : "border-border",
            !isDragOver &&
              !isUploading &&
              !disabled &&
              "pointer-fine:group-hover/preview:border-primary/50",
            (disabled || isUploading) && "cursor-default",
            disabled && "opacity-50",
            isUploading && "w-32 border-dashed",
            isUploading && (size === "small" ? "h-24" : "h-40"),
            className,
          )}
        >
          {isUploading ? (
            <div className="bg-muted/20 absolute inset-0 flex h-full w-full min-w-24 items-center justify-center">
              <div className="flex flex-col items-center gap-2 p-4 text-center">
                <Loader2 className="text-primary size-5 animate-spin" />
                <span className="text-muted-foreground text-xs font-medium">
                  Przesyłanie…
                </span>
              </div>
            </div>
          ) : canUseNextImage ? (
            <Image
              src={image}
              alt="Podgląd zdjęcia"
              width={targetWidth}
              height={targetHeight}
              className={cn(
                "h-auto w-auto max-w-full scale-[1.02] object-contain",
                heightClass,
              )}
              draggable={false}
              unoptimized={false}
            />
          ) : (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={image}
              alt="Podgląd zdjęcia"
              className={cn(
                "h-auto w-auto max-w-full scale-[1.02] object-contain",
                heightClass,
              )}
              draggable={false}
            />
          )}
        </div>
        {isUploading || disabled ? null : (
          <>
            <div
              aria-hidden="true"
              className={cn(
                "pointer-events-none absolute inset-0 flex items-center justify-center rounded-lg backdrop-blur-[1px] transition-opacity duration-200",
                isDragOver
                  ? "bg-primary/10 opacity-100"
                  : "bg-black/20 opacity-0 pointer-fine:group-hover/preview:opacity-100",
              )}
            >
              <div
                className={cn(
                  "flex items-center gap-2 rounded-full px-4 py-2 shadow-sm",
                  isDragOver
                    ? "bg-primary text-primary-foreground"
                    : "bg-background/90 text-foreground",
                )}
              >
                <ImageIcon className="size-4" />
                <span className="text-xs font-semibold">
                  {isDragOver ? "Upuść, aby zmienić" : "Zmień"}
                </span>
              </div>
            </div>
            <Button
              type="button"
              variant="destructive"
              size="icon-sm"
              // Solid like the "Zmień" pill, so the darkened image does not
              // show through the translucent destructive background.
              className="bg-background/90 hover:bg-background absolute top-2 right-2 z-10 rounded-full shadow-sm transition-opacity pointer-fine:opacity-0 pointer-fine:group-focus-within/preview:opacity-100 pointer-fine:group-hover/preview:opacity-100"
              title="Usuń zdjęcie"
              aria-label="Usuń zdjęcie"
              onClick={() => {
                onImageChange({ image: null, imageUrl: null, uploadId: null });
              }}
            >
              <Trash2 className="size-4" />
            </Button>
          </>
        )}
      </div>

      <ImageDialog
        open={dialogOpen}
        onOpenChange={handleDialogOpenChange}
        image={image}
        imageUrl={imageUrl}
        imageUploadId={imageUploadId}
        imageWidth={imageWidth}
        imageHeight={imageHeight}
        onImageChange={onImageChange}
        onUpload={onUpload}
        disabled={disabled}
      />
    </>
  );
}
