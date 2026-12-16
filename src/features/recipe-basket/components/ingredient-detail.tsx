"use client";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { ProductImage } from "@/components/ui/product-image";
import { SelectMenu } from "@/components/ui/select-menu";
import { ICONS } from "@/config/figma-assets";
import { useConversationStore, type Exchange } from "@/features/conversation/conversation-store";
import { cn } from "@/lib/cn";
import type { Recipe } from "@/services/contracts/catalog";

import { needsText, type KitRow } from "../kit";
import { cleanBrand } from "@/domain/product-title";

const LONG_DESCRIPTION = 120;

/**
 * 10_State_RecipeProductDetail (1:3075): breadcrumb, photo, description, preparation, back.
 * Phones: breadcrumb left (navigation), then one centred column: photo, copy, pickers, Back.
 * From `sm`: Figma's photo-left / copy-right row.
 */
export function IngredientDetail({
  exchange,
  recipe,
  row,
  readOnly,
  onBack,
  menuOpen,
}: {
  exchange: Exchange;
  recipe: Recipe;
  row: KitRow;
  readOnly: boolean;
  onBack: () => void;
  menuOpen?: boolean | undefined;
}) {
  const updateUi = useConversationStore((s) => s.updateUi);
  const { ingredient, product } = row;
  const prep = product.preparation;
  // Phones centre the detail under the centred photo; a long description stays left-aligned
  // (centred multi-line paragraphs are hard to read).
  const longCopy = (ingredient.description?.length ?? 0) > LONG_DESCRIPTION;

  return (
    <section
      aria-label={`${ingredient.label} details`}
      className="flex w-full min-w-0 flex-col items-center gap-6 rounded-lg px-1.5 sm:gap-8"
      data-testid="ingredient-detail"
    >
      <div className="flex w-full items-center overflow-x-auto border-b border-row-divider py-5">
        <nav
          aria-label="Breadcrumb"
          className="flex min-w-0 items-center gap-3 text-base leading-[1.2] sm:text-lg"
        >
          <button
            type="button"
            onClick={onBack}
            aria-label={`Back to ${recipe.breadcrumb}`}
            className="flex size-8 shrink-0 items-center justify-center"
          >
            <Icon asset={ICONS.breadcrumbBack} size={17} className="-rotate-[135deg]" />
          </button>
          <button type="button" onClick={onBack} className="font-bold whitespace-nowrap text-text">
            {recipe.breadcrumb}
          </button>
          <span aria-hidden className="text-ink">
            /
          </span>
          <span aria-current="page" className="truncate text-text">
            {ingredient.label}
          </span>
        </nav>
      </div>
      <div className="flex w-full flex-col items-center gap-4 sm:flex-row sm:items-start sm:gap-10">
        <div data-testid="ingredient-detail-photo" className="w-[176px] shrink-0 sm:w-[160px]">
          <ProductImage
            image={product.image}
            alt={product.name}
            ratio="3/2"
            surface="plain"
            inset="none"
            sizes="176px"
            className="max-sm:aspect-square"
          />
        </div>
        <div
          data-testid="ingredient-detail-copy"
          className="flex w-full min-w-0 flex-1 flex-col items-center gap-2.5 text-center sm:items-start sm:pt-1.5 sm:text-left"
        >
          {ingredient.description && (
            <p
              className={cn(
                "text-base leading-normal text-pretty text-text sm:text-lg",
                longCopy && "self-stretch text-left",
              )}
            >
              {ingredient.description}
            </p>
          )}
          <p className="text-sm text-text-muted">
            {needsText(row)} · {product.brand ? `${cleanBrand(product.brand)} ` : ""}
            {row.variant.label}
          </p>
          <div className="flex flex-wrap items-start justify-center gap-2.5 sm:justify-start">
            {prep && !readOnly && (
              <SelectMenu
                key={menuOpen ? "open" : "closed"}
                label={prep.label}
                value={row.preparation ?? prep.options[0]!}
                defaultOpen={menuOpen}
                options={prep.options.map((o) => ({ value: o, label: o }))}
                onChange={(value) =>
                  updateUi(exchange.id, {
                    preparation: { ...exchange.ui.preparation, [ingredient.id]: value },
                  })
                }
                valueClassName="text-text"
              />
            )}
            {prep && readOnly && <span className="text-[15px] text-text">{row.preparation}</span>}
            {!readOnly && product.variants.length > 1 && (
              <SelectMenu
                label={`${ingredient.label} pack size`}
                value={row.variant.id}
                options={product.variants.map((v) => ({ value: v.id, label: v.label }))}
                onChange={(id) =>
                  updateUi(exchange.id, {
                    recipeVariant: { ...exchange.ui.recipeVariant, [ingredient.id]: id },
                  })
                }
              />
            )}
          </div>
        </div>
      </div>
      <Button variant="confirm" onClick={onBack} data-testid="back-to-recipe">
        Back to Recipe
      </Button>
    </section>
  );
}
