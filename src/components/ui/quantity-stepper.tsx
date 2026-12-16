import { ICONS } from "@/config/figma-assets";
import { MAX_LINE_QUANTITY } from "@/domain/cart";
import { cn } from "@/lib/cn";

import { Icon } from "./icon";

type QuantityStepperProps = {
  value: number;
  onChange: (next: number) => void;
  label: string;
  className?: string;
  /** Minimum reachable with "−". 0 lets the stepper remove the item. */
  min?: number;
  /** Upper bound (stock), capped at the per-line limit. */
  max?: number | undefined;
};

/**
 * Figma 1:880 / 1:2513 layout (− value +), restyled neutral: it repeats on every card and cart
 * row, so it should not compete with the one orange primary action. Hit areas are 28px.
 */
export function QuantityStepper({
  value,
  onChange,
  label,
  className,
  min = 0,
  max = MAX_LINE_QUANTITY,
}: QuantityStepperProps) {
  const limit = Math.min(max, MAX_LINE_QUANTITY);
  return (
    <div
      role="group"
      aria-label={`Quantity of ${label}`}
      className={cn(
        "inline-flex items-center justify-center gap-1 overflow-clip rounded-xl border border-neutral-200 bg-white px-1 py-1 text-base leading-6 font-semibold text-text shadow-xs",
        className,
      )}
    >
      <button
        type="button"
        aria-label={value - 1 <= 0 && min === 0 ? `Remove ${label}` : `Decrease ${label}`}
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
        className="relative flex size-7 items-center justify-center rounded-md after:absolute after:-inset-2 after:content-[''] enabled:hover:bg-black/[0.05] disabled:opacity-40"
      >
        <Icon asset={ICONS.minus} size={16} className="invert" />
      </button>
      <output aria-live="polite" className="min-w-[2ch] text-center tabular-nums">
        {value}
      </output>
      <button
        type="button"
        aria-label={`Increase ${label}`}
        disabled={value >= limit}
        title={value >= limit ? `Maximum ${limit}` : undefined}
        onClick={() => onChange(value + 1)}
        className="relative flex size-7 items-center justify-center rounded-md after:absolute after:-inset-2 after:content-[''] enabled:hover:bg-black/[0.05] disabled:opacity-40"
      >
        <Icon asset={ICONS.plusSmall} size={16} className="invert" />
      </button>
    </div>
  );
}
