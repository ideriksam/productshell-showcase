"use client";

import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { ProductImage } from "@/components/ui/product-image";
import { QuantityStepper } from "@/components/ui/quantity-stepper";
import { ICONS } from "@/config/figma-assets";
import { formatMoney } from "@/domain/money";
import { cn } from "@/lib/cn";
import { services } from "@/services";
import type { Product, Variant } from "@/services/contracts/catalog";
import { cleanBrand, nameHasBrand, productTitle } from "@/domain/product-title";

/** Variant chips (Figma 1:2107): px8 py4 radius 6, Outfit 16/1.1; selected #FFE9E7 + #FF5543. */
export function VariantChips({
  product,
  value,
  onChange,
}: {
  product: Product;
  value: string | null;
  onChange: (variantId: string) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={`${product.name} size`}
      className="flex w-full flex-wrap content-start gap-1.5"
    >
      {product.variants.map((variant) => {
        const selected = variant.id === value;
        const available = services.catalog.isVariantAvailable(product, variant);
        return (
          <button
            key={variant.id}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={!available}
            title={available ? undefined : "Out of stock"}
            onClick={() => onChange(variant.id)}
            className={cn(
              "flex min-h-7 items-center justify-center rounded-md border px-2 py-1 text-center text-sm leading-[1.1] whitespace-nowrap sm:text-base",
              selected
                ? "border-brand bg-brand-soft text-brand"
                : "border-transparent bg-variant text-text enabled:hover:border-dash",
              !available && "line-through opacity-50",
            )}
          >
            {variant.label}
          </button>
        );
      })}
    </div>
  );
}

export type ProductCardAction =
  | {
      kind: "add";
      quantity: number;
      inCart: number;
      onAdd: () => void;
      onQuantity: (q: number) => void;
      maxQuantity?: number | undefined;
    }
  | { kind: "confirm"; label: string; onConfirm: () => void }
  | { kind: "select-type"; onOpen: () => void; ready: boolean; onAdd: () => void; open: boolean }
  | { kind: "unavailable" }
  | { kind: "substitute"; onSubstitute: () => void };

type ProductCardProps = {
  product: Product;
  /** Selected size; null when the size has not been chosen yet. */
  variantId: string | null;
  typeId?: string | null | undefined;
  onVariantChange?: ((variantId: string) => void) | undefined;
  showVariants?: boolean;
  action: ProductCardAction;
  /** Why the size or quantity is what it is ("2 × 1kg for 2 kg"). */
  note?: string | undefined;
  /**
   * Packs the action will add (the requested quantity) for kinds without their own count
   * (select-type, confirm, substitute), so every card prices the same way. Default 1.
   */
  quantity?: number | undefined;
  /** Rendered inside the card (product-type popover). */
  overlay?: ReactNode;
  className?: string;
};

/**
 * Price line. One pack: its price. Several: the quantity-adjusted total, then "2 × ₹32" so the
 * total is never mistaken for a pack price. No size chosen yet: the pack price ("from ₹28",
 * "each" when several are requested). Display only: cart and checkout totals are computed
 * elsewhere from the same catalogue prices.
 */
function priceText(product: Product, variant: Variant | undefined, quantity: number) {
  const count = Math.max(1, Math.floor(quantity));
  if (variant) {
    const unit = formatMoney(variant.pricePaise);
    return count > 1
      ? { main: formatMoney(variant.pricePaise * count), detail: `${count} × ${unit}`, total: true }
      : { main: unit };
  }
  const min = Math.min(...product.variants.map((v) => v.pricePaise));
  const main = product.variants.length > 1 ? `from ${formatMoney(min)}` : formatMoney(min);
  return count > 1 ? { main, detail: "each" } : { main };
}

/**
 * CardProduct (Figma 1:712): white, #F7F2F2 border, radius 12, p8; square image slot on #EFF2F7
 * (radius 14.634) with the rating badge; name Outfit Bold 18, subtitle Outfit 16, variant chips,
 * hand-drawn divider, then the action row.
 *
 * Responsive: the card fills its grid cell (max 216px = the Figma card) instead of a fixed
 * 200px image, so two cards fit side by side from 320px. Text wraps / clamps; the action row
 * wraps rather than clipping controls.
 */
export function ProductCard({
  product,
  variantId,
  typeId,
  onVariantChange,
  showVariants = true,
  action,
  note,
  quantity,
  overlay,
  className,
}: ProductCardProps) {
  const { catalog } = services;
  const variant = catalog.findVariant(product, variantId);
  const unavailable = action.kind === "unavailable";
  const image =
    unavailable && product.unavailableImage
      ? product.unavailableImage
      : catalog.imageFor(product, variant?.id, typeId);
  const showChips = showVariants && !!onVariantChange && product.variants.length > 1;
  // Size text only where no chip shows it: the highlighted chip already names the chosen size,
  // and a single-variant product (no chips) keeps its pack size here.
  const sizeText = showChips
    ? null
    : (variant?.label ?? (product.variants.length === 1 ? product.variants[0]?.label : null));
  const subtitle = [nameHasBrand(product) ? null : cleanBrand(product.brand ?? ""), sizeText]
    .filter(Boolean)
    .join(" · ");
  const label = `${productTitle(product)}${variant ? ` ${variant.label}` : ""}`;

  return (
    <article
      aria-label={label}
      data-testid={`product-card-${product.id}`}
      className={cn(
        // Five rows: photo / title / subtitle / extras / action. Inside a CardGrid these are the
        // grid's own row tracks (subgrid), so titles and actions align per row; standalone (e.g.
        // CardPair) the extras row absorbs spare height and the action stays at the bottom.
        // Every section is pinned to its row (row-start-N): an empty subtitle or extras section
        // is display:none, and auto-placement would otherwise slide the price and CTA up into
        // another track, out of line with the neighbouring card.
        "relative grid w-full min-w-0 grid-rows-[auto_auto_auto_1fr_auto] gap-y-1.5 rounded-xl border border-product-border bg-white p-2 max-[359px]:gap-y-1 max-[359px]:p-1.5",
        className,
      )}
    >
      <ProductImage
        className="row-start-1"
        image={image}
        sizes="(min-width: 640px) 200px, 45vw"
        dimmed={unavailable && !product.unavailableImage}
      >
        {/* Only real state badges (no synthetic ratings or popularity). */}
        {unavailable && (
          <span className="absolute bottom-1.5 left-1.5 rounded-[14px] bg-danger px-1.5 py-0.5 text-[13px] leading-[1.1] font-medium text-white">
            OUT OF STOCK
          </span>
        )}
      </ProductImage>
      {/* Row 2: title. Clamped at 2 lines but never reserves a 2nd line it doesn't use; in a
          CardGrid row the subgrid gives every title the height of that row's tallest one. */}
      <h3
        data-testid="product-title"
        className="row-start-2 line-clamp-2 text-[15px] leading-snug font-bold break-words text-text max-[359px]:text-sm sm:text-lg"
      >
        {product.name}
      </h3>
      {/* Row 3: subtitle only when it adds information (brand not already in the name, and/or
          the chosen size); never a repeat of the title. */}
      <p
        data-testid="product-subtitle"
        className="row-start-3 -mt-1 truncate text-[13px] leading-normal text-text empty:hidden sm:text-base"
      >
        {subtitle}
      </p>
      {/* Row 4: optional extras (size chips, why-this-size note). */}
      <div className="row-start-4 flex w-full min-w-0 flex-col gap-1.5 empty:hidden">
        {showChips && onVariantChange && (
          <VariantChips product={product} value={variant?.id ?? null} onChange={onVariantChange} />
        )}
        {note && <p className="text-xs leading-snug text-text-muted sm:text-sm">{note}</p>}
      </div>
      {/* Row 5: divider + action, bottom-aligned so price and CTA line up across the row. */}
      <div className="row-start-5 flex w-full flex-col gap-1.5 self-end">
        <div className="flex h-[2.26px] w-full items-center justify-center" aria-hidden>
          <div className="w-full rotate-[0.65deg]">
            <Icon asset={ICONS.productDivider} width={200} height={1} className="h-px w-full" />
          </div>
        </div>
        <ActionRow
          action={action}
          product={product}
          variant={variant}
          name={label}
          quantity={quantity}
        />
      </div>
      {overlay}
    </article>
  );
}

/** Phones: full-width, 44px, compact type (fits a ~130px column without wrapping badly). */
const PHONE_CTA =
  "max-sm:min-h-11 max-sm:w-full max-sm:px-2 max-sm:text-[15px] max-sm:leading-tight";

/**
 * One action layout for every card kind (search, type selection, fuzzy confirmation, substitute):
 * the price line ("₹72", or "from ₹28" until a size is chosen) above one full-width primary
 * action, so cards in the same grid never mix layouts. Out of stock shows only its state.
 */
function ActionRow({
  action,
  product,
  variant,
  name,
  quantity = 1,
}: {
  action: ProductCardAction;
  product: Product;
  variant: Variant | undefined;
  name: string;
  quantity?: number | undefined;
}) {
  if (action.kind === "unavailable") {
    return (
      <Button variant="unavailable" className={cn("w-full", PHONE_CTA)} disabled>
        OUT OF STOCK
      </Button>
    );
  }
  const count = action.kind === "add" ? action.inCart || action.quantity : quantity;
  const price = priceText(product, variant, count);
  return (
    <div className="flex w-full flex-col items-stretch gap-1.5">
      <p
        data-testid="product-price"
        className="flex flex-wrap items-baseline gap-x-1.5 text-[15px] leading-normal font-bold text-text sm:text-lg"
      >
        <span className="whitespace-nowrap">{price.main}</span>
        {price.detail && (
          <span
            data-testid="product-price-detail"
            className="text-xs font-medium whitespace-nowrap text-text-muted sm:text-sm"
          >
            {/* Read as "₹64 for 2 × ₹32", not "₹64 2 × ₹32". */}
            {"total" in price && <span className="sr-only">for </span>}
            {price.detail}
          </span>
        )}
      </p>
      <ActionButton action={action} product={product} variant={variant} name={name} />
    </div>
  );
}

function ActionButton({
  action,
  product,
  variant,
  name,
}: {
  action: Exclude<ProductCardAction, { kind: "unavailable" }>;
  product: Product;
  variant: Variant | undefined;
  name: string;
}) {
  const full = cn("w-full", PHONE_CTA);
  switch (action.kind) {
    case "add":
      return action.inCart > 0 ? (
        <QuantityStepper
          value={action.inCart}
          label={name}
          max={action.maxQuantity}
          onChange={action.onQuantity}
          className="w-full justify-between max-sm:min-h-11"
        />
      ) : variant ? (
        <Button
          onClick={action.onAdd}
          aria-label={`Add ${action.quantity} ${name}`}
          className={full}
        >
          Add {action.quantity}
        </Button>
      ) : (
        <Button disabled aria-label={`Choose a size of ${product.name} first`} className={full}>
          Choose size
        </Button>
      );
    case "confirm":
      return (
        <Button
          variant="confirm"
          className={cn(full, "whitespace-normal")}
          onClick={action.onConfirm}
        >
          {action.label}
        </Button>
      );
    case "select-type":
      return action.ready ? (
        <Button className={full} onClick={action.onAdd} disabled={!variant}>
          {variant ? "Add" : "Choose size"}
        </Button>
      ) : (
        <Button
          className={full}
          onClick={action.onOpen}
          aria-haspopup="dialog"
          aria-expanded={action.open}
          data-type-trigger
        >
          Select type
        </Button>
      );
    case "substitute":
      return (
        <Button
          className={cn(full, "whitespace-normal")}
          onClick={action.onSubstitute}
          disabled={!variant}
        >
          {variant ? "Substitute & Add" : "Choose size"}
        </Button>
      );
  }
}

/**
 * Layout for result cards. Each card spans five row tracks and adopts them as a subgrid, so in a
 * row of cards the titles share one height (one line if they all fit, two if any needs it), and
 * prices / CTAs line up; rows are independent of each other. Row spacing comes from card
 * margins because the subgrid replaces the grid's row gap inside each card.
 * Phones: exactly two equal columns (`repeat(2, minmax(0, 1fr))`),
 * never one oversized column; a single card is centred at the Figma card width. From `sm`: as
 * many 136–216px columns as fit, centred. Rows stretch so cards in a row share a height.
 */
export function CardGrid({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      data-testid="card-grid"
      className={cn(
        "grid w-full grid-cols-2 gap-x-2 gap-y-0 min-[360px]:gap-x-3",
        "[&>article]:row-span-5 [&>article]:mb-2 [&>article]:grid-rows-subgrid min-[360px]:[&>article]:mb-3 sm:[&>article]:mb-4",
        "sm:grid-cols-[repeat(auto-fit,minmax(min(136px,100%),216px))] sm:justify-center sm:gap-x-4",
        "[&>*:only-child]:col-span-2 [&>*:only-child]:mx-auto [&>*:only-child]:max-w-[216px] sm:[&>*:only-child]:col-span-1",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Two cards with a separator between them ("(or)" for fuzzy, an arrow for substitutes). */
export function CardPair({
  first,
  separator,
  second,
}: {
  first: ReactNode;
  separator: ReactNode;
  second: ReactNode;
}) {
  return (
    <div className="grid w-full max-w-[490px] grid-cols-[minmax(0,216px)_auto_minmax(0,216px)] items-center justify-center gap-2 rounded-xl sm:gap-3 sm:p-2">
      {first}
      <div className="flex justify-center">{separator}</div>
      {second}
    </div>
  );
}
