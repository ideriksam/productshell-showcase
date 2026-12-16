"use client";

import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

import { LottiePlayer } from "./lottie-player";

export type AnimationAsset = {
  /** Lottie JSON (/public/lottie/…), same origin. */
  lottie: string;
  /** Static image: the reduced-motion state and the fallback if the Lottie can't load. */
  still: string;
  /** Composition size (sets the reserved aspect ratio, so loading never shifts layout). */
  width: number;
  height: number;
};

/**
 * The one wrapper for every branded animation (splash logo, voice glyph, cart glyph, success):
 *   • fixed aspect ratio from the asset: no layout shift while loading
 *   • transparent background
 *   • prefers-reduced-motion: the still (or `still` override), the player is never loaded
 *   • load failure: the still
 *   • `placeholder` covers the gap before the first frame (e.g. the original static glyph)
 *   • `playKey` replays (cart count increase); `startFrame` catches up to elapsed time (splash)
 *   • decorative unless `label` is given (no extra screen-reader announcements)
 */
export function BrandAnimation({
  asset,
  label,
  loop = false,
  lazy = true,
  playKey,
  startFrame,
  placeholder,
  still,
  onReady,
  className,
}: {
  asset: AnimationAsset;
  /** Accessible description; omit for decorative animations. */
  label?: string;
  loop?: boolean;
  lazy?: boolean;
  playKey?: number;
  startFrame?: () => number;
  placeholder?: ReactNode;
  /** Replaces the default still <img> (e.g. the original icon at its own size). */
  still?: ReactNode;
  onReady?: () => void;
  className?: string;
}) {
  const stillNode = still ?? (
    // eslint-disable-next-line @next/next/no-img-element -- tiny local still, intrinsic size
    <img
      src={asset.still}
      alt={label ?? ""}
      width={asset.width}
      height={asset.height}
      decoding="async"
      className="size-full object-contain"
      data-testid="brand-animation-still"
    />
  );
  return (
    <div
      className={cn("relative bg-transparent", className)}
      style={{ aspectRatio: `${asset.width} / ${asset.height}` }}
      data-testid="brand-animation"
    >
      <LottiePlayer
        src={asset.lottie}
        loop={loop}
        lazy={lazy}
        still={stillNode}
        fallback={stillNode}
        placeholder={placeholder}
        className="size-full"
        {...(playKey !== undefined ? { playKey } : {})}
        {...(startFrame ? { startFrame } : {})}
        {...(onReady ? { onReady } : {})}
        {...(label ? { label } : {})}
      />
    </div>
  );
}
