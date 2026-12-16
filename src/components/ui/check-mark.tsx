import { Icon } from "@/components/ui/icon";
import { ICONS } from "@/config/figma-assets";
import { cn } from "@/lib/cn";

/**
 * The shared selection checkbox mark (visual only; the parent is the `role="checkbox"` control
 * and must carry `group/check`). ProductShell's selection language, same as variant chips and
 * option pills:
 *   selected    coral #FF5543 fill, white check
 *   unselected  neutral border, white fill
 *   disabled    muted neutral fill and border (selected or not)
 * Selection is not "added to cart": added states keep the success (green) treatment elsewhere.
 * Keyboard focus draws a coral ring around the 20px box only (never on pointer taps), instead of
 * the browser outline around the whole 44px hit area.
 */
export function CheckMark({ checked, disabled }: { checked: boolean; disabled?: boolean }) {
  return (
    <span
      aria-hidden
      data-state={disabled ? "disabled" : checked ? "checked" : "unchecked"}
      className={cn(
        "relative size-5 shrink-0 overflow-clip rounded-md border-[1.5px] transition-colors duration-150 group-active/check:scale-95",
        "group-focus-visible/check:ring-2 group-focus-visible/check:ring-brand group-focus-visible/check:ring-offset-2",
        disabled
          ? "border-neutral-300 bg-neutral-100"
          : checked
            ? "border-brand bg-brand"
            : "border-neutral-400 bg-white group-hover/check:border-neutral-500",
      )}
    >
      {checked && (
        <span className={cn("absolute inset-[calc(15%-0.7px)]", disabled && "opacity-50 invert")}>
          <Icon asset={ICONS.checkboxCheck} size={14} className="size-full" />
        </span>
      )}
    </span>
  );
}
