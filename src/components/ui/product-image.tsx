import Image from "next/image";

import { cn } from "@/lib/cn";

type ProductImageProps = {
  image: { src: string; width: number; height: number } | null | undefined;
  /** Accessible name; leave empty when the product name is already announced next to it. */
  alt?: string;
  /**
   * `sizes` for next/image: the rendered slot width per breakpoint, so the browser downloads
   * the right resolution (e.g. "(min-width: 640px) 200px, 45vw").
   */
  sizes: string;
  /**
   * contain (default): grocery packshots. The whole pack stays visible (caps, corners, labels).
   * cover: only for lifestyle / recipe photography whose composition is meant to be cropped.
   */
  fit?: "contain" | "cover";
  /** Inner breathing room for packshots, as a share of the slot. */
  inset?: "none" | "sm" | "md";
  /** Slot aspect ratio. The slot, not the image, decides the layout size. */
  ratio?: "square" | "4/3" | "3/2";
  surface?: "product" | "plain";
  dimmed?: boolean;
  priority?: boolean;
  className?: string | undefined;
  rounded?: string;
  children?: React.ReactNode;
};

const RATIO = { square: "aspect-square", "4/3": "aspect-[4/3]", "3/2": "aspect-[3/2]" } as const;
const INSET = { none: "p-0", sm: "p-[5%]", md: "p-[9%]" } as const;

/**
 * Product image slot. The slot has a fixed aspect ratio and fills its column width, so tall
 * bottles, wide bags and loose produce all line up in identical boxes. With `fit="contain"` the
 * image keeps its intrinsic aspect ratio, is centred, and is never cropped, stretched, transformed
 * or upscaled beyond the slot. Without an image a neutral placeholder is shown.
 */
export function ProductImage({
  image,
  alt = "",
  sizes,
  fit = "contain",
  inset = "sm",
  ratio = "square",
  surface = "product",
  dimmed = false,
  priority = false,
  className,
  rounded = "rounded-[14.634px]",
  children,
}: ProductImageProps) {
  return (
    <div
      className={cn(
        "relative w-full shrink-0 overflow-hidden",
        RATIO[ratio],
        rounded,
        surface === "product" ? "bg-product-surface" : "bg-white",
        className,
      )}
      data-testid="product-image"
      data-fit={fit}
    >
      {image ? (
        <div className={cn("absolute inset-0", fit === "contain" && INSET[inset])}>
          <div className="relative size-full">
            <Image
              src={image.src}
              alt={alt}
              fill
              sizes={sizes}
              priority={priority}
              className={cn(
                fit === "contain" ? "object-contain object-center" : "object-cover",
                dimmed && "opacity-60 grayscale",
              )}
            />
          </div>
        </div>
      ) : (
        <div
          role={alt ? "img" : undefined}
          aria-label={alt || undefined}
          className="absolute inset-0 flex items-center justify-center text-sm text-text-muted"
        >
          <svg
            aria-hidden
            viewBox="0 0 24 24"
            className="size-1/3 max-w-12 text-dash"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <rect x="3" y="5" width="18" height="14" rx="2" />
            <path d="m3 16 5-5 4 4 3-3 6 6" />
          </svg>
        </div>
      )}
      {children}
    </div>
  );
}
