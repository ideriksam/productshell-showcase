import type { ButtonHTMLAttributes } from "react";

import { cn } from "@/lib/cn";

/**
 * Button hierarchy. Orange is reserved for the one primary action in a view; everything else is
 * neutral so the primary action stands out.
 *
 *   primary      #FF5543 fill (Figma Primary Button 1:2116): the main next step
 *   secondary    white, neutral border: alternatives (Cancel, Change, Skip)
 *   tertiary     no border or fill: low-emphasis links in a row
 *   destructive  white, soft red text and border: removes data (Clear cart). Confirmed in a dialog.
 *   danger       #E22020 fill, white text (4.9:1): the final "yes, remove it" in that dialog
 *   confirm      #404145 fill, dashed orange border (Figma 1:1724: fuzzy match / review "Add")
 *   dark         #404145 fill (Figma 1:3340 "Use Current Location")
 *   unavailable  grey (Figma 1:2246: out of stock)
 *
 * Sizes: compact (product cards), md (44px, default for dialogs and action rows), block (full width).
 */
const VARIANTS = {
  primary: "border-brand bg-brand text-white shadow-xs",
  secondary: "border-neutral-200 bg-white text-text shadow-xs enabled:hover:bg-neutral-50",
  tertiary: "border-transparent bg-transparent text-text-muted enabled:hover:bg-black/[0.04]",
  destructive: "border-danger/25 bg-white text-danger enabled:hover:bg-danger/[0.05]",
  danger: "border-danger bg-danger text-white shadow-xs",
  confirm: "border-dashed border-brand bg-text text-white shadow-xs",
  dark: "border-text bg-text text-white shadow-xs",
  unavailable: "border-disabled bg-disabled text-text",
} as const;

const SIZES = {
  compact: "px-3 py-1.5",
  md: "min-h-(--control) px-4",
  block: "min-h-(--control) w-full px-[15px] py-2.5",
} as const;

export type ButtonVariant = keyof typeof VARIANTS;

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: keyof typeof SIZES;
};

/** Class names for links styled as buttons (same hierarchy). */
export function buttonClass(
  variant: ButtonVariant = "primary",
  size: keyof typeof SIZES = "md",
  className?: string,
) {
  return cn(
    "inline-flex items-center justify-center gap-2 overflow-clip rounded-xl border text-base leading-6 font-semibold whitespace-nowrap transition-[filter,opacity,background-color] disabled:cursor-not-allowed",
    variant !== "unavailable" && "disabled:opacity-50",
    (variant === "primary" ||
      variant === "confirm" ||
      variant === "dark" ||
      variant === "danger") &&
      "enabled:hover:brightness-95 enabled:active:brightness-90",
    SIZES[size],
    VARIANTS[variant],
    className,
  );
}

export function Button({
  variant = "primary",
  size = "compact",
  className,
  type = "button",
  ...props
}: ButtonProps) {
  return <button type={type} className={buttonClass(variant, size, className)} {...props} />;
}

/**
 * Two-column action row (Cancel | Confirm, Skip | Add, Clear | Checkout). The primary action is
 * always last (right on wide screens, and right on phones too, where the row stays two columns).
 */
export function ActionPair({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={cn("grid w-full grid-cols-2 gap-2 sm:gap-3", className)}>{children}</div>;
}
