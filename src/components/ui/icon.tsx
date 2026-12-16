import type { ImageAsset } from "@/config/figma-assets";
import { cn } from "@/lib/cn";

type IconProps = {
  asset: ImageAsset;
  /** Rendered box in CSS px; defaults to the asset's intrinsic size. */
  size?: number;
  width?: number;
  height?: number;
  className?: string | undefined;
  /** Leave empty for decorative icons (the default). */
  alt?: string;
};

/** Original Figma SVG icon. Plain <img>: vector assets need no raster optimisation. */
export function Icon({ asset, size, width, height, className, alt = "" }: IconProps) {
  const w = width ?? size ?? asset.width;
  const h = height ?? size ?? asset.height;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={asset.src}
      width={w}
      height={h}
      alt={alt}
      aria-hidden={alt === "" ? true : undefined}
      draggable={false}
      decoding="async"
      className={cn("block shrink-0 select-none", className)}
      style={{ width: w, height: h }}
    />
  );
}
