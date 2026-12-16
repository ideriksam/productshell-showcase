"use client";

import { CheckMark } from "@/components/ui/check-mark";
import { ProductImage } from "@/components/ui/product-image";
import { SelectMenu } from "@/components/ui/select-menu";
import { formatMoney } from "@/domain/money";
import { useConversationStore, type Exchange } from "@/features/conversation/conversation-store";
import { cn } from "@/lib/cn";

import { needsText, rowTitle, type KitRow } from "../kit";

/**
 * RowIngredient (Figma 1:2645 active / 1:2666 default): checkbox, name + price, what the recipe
 * needs, brand, pack size, detail, photo. On narrow screens the controls wrap under the name.
 */
export function IngredientRow({
  exchange,
  row,
  active,
  first,
  readOnly,
  onActivate,
  onOpenDetail,
}: {
  exchange: Exchange;
  row: KitRow;
  active: boolean;
  first: boolean;
  readOnly: boolean;
  onActivate: () => void;
  onOpenDetail: () => void;
}) {
  const updateUi = useConversationStore((s) => s.updateUi);
  const { ingredient, product } = row;
  const { ui } = exchange;
  const locked = readOnly || !row.available;
  /**
   * Selection source of truth: the exchange's `recipeSelected` id list, read fresh from the store
   * at click time (never a render-time copy), so rapid toggles can't apply to a stale list.
   */
  const toggle = () => {
    if (locked) return;
    const current = useConversationStore.getState().exchanges.find((x) => x.id === exchange.id)
      ?.ui.recipeSelected;
    const selected = new Set(current ?? []);
    if (selected.has(ingredient.id)) selected.delete(ingredient.id);
    else selected.add(ingredient.id);
    updateUi(exchange.id, { recipeSelected: [...selected] });
  };

  return (
    <li
      data-testid={`ingredient-${ingredient.id}`}
      onPointerEnter={onActivate}
      onFocusCapture={onActivate}
      className={cn(
        "flex w-full min-w-0 flex-col items-center rounded-lg px-1.5",
        active && "bg-row-highlight",
      )}
    >
      <div
        className={cn(
          "grid w-full min-w-0 grid-cols-[auto_minmax(0,1fr)_72px] items-center gap-x-3 gap-y-2 py-4 sm:grid-cols-[auto_minmax(0,1fr)_auto_auto_160px] sm:gap-x-4 sm:py-5",
          !first && !active && "border-t border-row-divider",
        )}
      >
        {/* 44px hit area around the 20px Figma box (1:2650); the name toggles too. */}
        <button
          type="button"
          role="checkbox"
          aria-checked={row.selected}
          aria-label={`Include ${ingredient.label}`}
          disabled={locked}
          onClick={toggle}
          className="group/check -m-3 flex size-11 shrink-0 items-center justify-center rounded-lg outline-none focus-visible:outline-none"
        >
          <CheckMark checked={row.selected} disabled={locked} />
        </button>
        <div className="flex min-w-0 flex-col items-start gap-1">
          {/* Tapping the name toggles the item (pointer convenience; the checkbox is the control). */}
          <p
            onClick={toggle}
            className={cn(
              "flex flex-wrap items-start gap-x-[7px] text-base leading-[1.2] font-semibold sm:text-lg",
              !locked && "cursor-pointer select-none",
            )}
          >
            <span className="text-ink">{rowTitle(row)}</span>
            <span className="text-text">{formatMoney(row.price)}</span>
          </p>
          <p className="text-xs leading-snug text-text-muted sm:text-sm">
            {row.available ? needsText(row) : "Out of stock"}
          </p>
          {product.brand && row.brands.length > 1 && !readOnly ? (
            <SelectMenu
              appearance="inline"
              label={`${ingredient.label} brand`}
              value={product.id}
              options={row.brands.map((b) => ({ value: b.id, label: b.brand ?? b.name }))}
              onChange={(id) =>
                updateUi(exchange.id, {
                  recipeBrand: { ...ui.recipeBrand, [ingredient.id]: id },
                  recipeVariant: { ...ui.recipeVariant, [ingredient.id]: "" },
                })
              }
            />
          ) : (
            product.brand && (
              <span className="text-[15px] leading-[1.2] text-text">{product.brand}</span>
            )
          )}
        </div>
        <div className="col-span-2 col-start-2 flex items-center gap-4 sm:col-span-1 sm:col-start-auto">
          {readOnly || product.variants.length < 2 ? (
            <span
              className={cn(
                "text-[15px] leading-[1.2] text-black",
                ingredient.display.monoQuantity && "font-mono",
              )}
            >
              {row.variant.label}
            </span>
          ) : (
            <SelectMenu
              label={`${ingredient.label} pack size`}
              value={row.variant.id}
              options={product.variants.map((v) => ({ value: v.id, label: v.label }))}
              onChange={(id) =>
                updateUi(exchange.id, {
                  recipeVariant: { ...ui.recipeVariant, [ingredient.id]: id },
                })
              }
              mono={ingredient.display.monoQuantity}
            />
          )}
          <DetailsButton
            label={ingredient.label}
            active={active}
            onClick={onOpenDetail}
            className="ml-auto sm:hidden"
          />
        </div>
        <DetailsButton
          label={ingredient.label}
          active={active}
          onClick={onOpenDetail}
          className="max-sm:hidden"
        />
        <div className="col-start-3 row-span-2 row-start-1 self-start sm:col-start-auto sm:row-span-1 sm:self-center">
          <ProductImage
            image={product.image}
            alt={product.name}
            ratio="3/2"
            surface="plain"
            inset="none"
            sizes="(min-width: 640px) 160px, 72px"
          />
        </div>
      </div>
    </li>
  );
}

/**
 * Opens the ingredient's detail view (a drill-in that replaces the list, with Back). Text plus a
 * standard right chevron, so it cannot be read as "play" or "next item"; 44px touch height.
 * The Figma glyph (1:2662, a filled triangle) was replaced for that reason.
 */
function DetailsButton({
  label,
  active,
  onClick,
  className,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${label} details`}
      aria-current={active ? "true" : undefined}
      className={cn(
        "flex min-h-(--control) shrink-0 items-center gap-0.5 rounded-lg px-2 text-sm font-semibold transition-colors hover:bg-black/5",
        active ? "text-brand" : "text-text-muted",
        className,
      )}
    >
      Details
      <svg
        aria-hidden
        viewBox="0 0 16 16"
        className="size-4"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M6 3.5 10.5 8 6 12.5" />
      </svg>
    </button>
  );
}
