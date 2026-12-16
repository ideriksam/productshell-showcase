"use client";

import { useEffect, useId, useRef, useState } from "react";

import { ICONS } from "@/config/figma-assets";
import { cn } from "@/lib/cn";

import { Icon } from "./icon";

type Option = { value: string; label: string };

type SelectMenuProps = {
  label: string;
  value: string;
  options: readonly Option[];
  onChange: (value: string) => void;
  /** field: bordered selector (1:2657 SelectorQuantity); inline: text + chevron (1:2694 SelectorBrand) */
  appearance?: "field" | "inline";
  mono?: boolean | undefined;
  valueClassName?: string | undefined;
  defaultOpen?: boolean | undefined;
  className?: string | undefined;
};

/**
 * Dropdown from Figma 1:3151 (selector) + 1:3157 (MenuChickenCut): white menu, #EEF1F5 border,
 * radius 12, p6, options p8 radius 8, selected option #F2F2F2 with a 20px check.
 * Keyboard: Enter/Space/ArrowDown open, arrows move, Enter selects, Escape closes.
 */
export function SelectMenu({
  label,
  value,
  options,
  onChange,
  appearance = "field",
  mono,
  valueClassName,
  defaultOpen = false,
  className,
}: SelectMenuProps) {
  const [open, setOpen] = useState(defaultOpen);
  const root = useRef<HTMLDivElement>(null);
  const listId = useId();
  const current = options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  const focusOption = (index: number) => {
    const items = root.current?.querySelectorAll<HTMLButtonElement>("[role=option]");
    items?.[(index + (items?.length ?? 1)) % (items?.length ?? 1)]?.focus();
  };

  return (
    <div
      ref={root}
      className={cn("relative", className)}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.stopPropagation();
          setOpen(false);
          root.current?.querySelector<HTMLButtonElement>("[aria-haspopup]")?.focus();
        }
      }}
    >
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={`${label}: ${current?.label ?? ""}`}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
            requestAnimationFrame(() =>
              focusOption(
                Math.max(
                  0,
                  options.findIndex((o) => o.value === value),
                ),
              ),
            );
          }
        }}
        className={cn(
          "inline-flex items-center gap-1 text-[15px] leading-[1.2] whitespace-nowrap",
          appearance === "field"
            ? "justify-center overflow-clip rounded-[10px] border border-dash bg-white py-2 pr-2 pl-3.5 text-black shadow-xs"
            : "gap-0.5 text-text",
          mono && "font-mono",
          valueClassName,
        )}
      >
        {current?.label}
        <Icon asset={ICONS.selectChevron} size={16} className="-scale-y-100" />
      </button>
      {open && (
        <div
          id={listId}
          role="listbox"
          aria-label={label}
          className="absolute top-[calc(100%+5px)] left-1/2 z-(--layer-popover) -translate-x-1/2 overflow-clip rounded-xl border border-chip-border bg-white p-1.5 shadow-xs"
          onKeyDown={(event) => {
            const items = Array.from(
              root.current?.querySelectorAll<HTMLButtonElement>("[role=option]") ?? [],
            );
            const index = items.indexOf(document.activeElement as HTMLButtonElement);
            if (event.key === "ArrowDown") {
              event.preventDefault();
              focusOption(index + 1);
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              focusOption(index - 1);
            }
          }}
        >
          <div className="flex flex-col gap-2">
            {options.map((option) => {
              const selected = option.value === current?.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    onChange(option.value);
                    setOpen(false);
                  }}
                  className={cn(
                    "flex w-full items-center gap-1 rounded-lg p-2 text-left text-[15px] leading-[1.2] whitespace-nowrap text-text hover:bg-menu-active focus-visible:bg-menu-active",
                    selected && "bg-menu-active",
                  )}
                >
                  {option.label}
                  {selected && <Icon asset={ICONS.menuCheck} size={20} />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
