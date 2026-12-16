"use client";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { QuantityStepper } from "@/components/ui/quantity-stepper";
import { ICONS } from "@/config/figma-assets";
import { lineKey } from "@/domain/cart";
import { formatMoney } from "@/domain/money";
import { useCartStore } from "@/features/cart/cart-store";
import { useConversationStore, type Exchange } from "@/features/conversation/conversation-store";
import { services } from "@/services";

import { kitLines, kitLinesKey, kitRows, kitTotal } from "../kit";
import { IngredientDetail } from "./ingredient-detail";
import { IngredientRow } from "./ingredient-row";

const TITLE_BADGE =
  "linear-gradient(91.3260032310346deg, rgba(255, 237, 235, 0) 0%, rgb(255, 237, 235) 47.115%, rgb(205, 221, 255) 100%)";

const DIET_LABEL = {
  vegetarian: "Vegetarian",
  vegan: "Vegan",
  eggetarian: "Contains egg",
  "non-vegetarian": "Non-vegetarian",
} as const;
/** Panel surface shared with checkout (CardRecipeBasket 1:2636 / CardCheckout 1:3229). */
export const PANEL_CLASS =
  "relative flex w-full min-w-0 flex-col items-center rounded-t-2xl border-x border-t border-product-border px-2.5 pt-4 shadow-panel sm:px-3.5";
export const PANEL_STYLE = {
  backgroundImage: "linear-gradient(to bottom, #f8f8f8 0%, rgba(248, 248, 248, 0) 49.519%)",
} as const;

/**
 * 04_RecipeBasket_Initial (1:2583) / 05_RecipeBasket_Review (1:2830) / 10 detail (1:3075).
 * The kit is a selection: ticking rows changes the kit, not the cart. "Add … to cart" adds the
 * selected packs in one confirmed step (functional correction: Figma showed the kit already in
 * the cart without the user confirming it).
 */
export function RecipeBasketCard({
  exchange,
  recipeId,
  detailMenuOpen,
}: {
  exchange: Exchange;
  recipeId: string;
  detailMenuOpen?: boolean | undefined;
}) {
  const recipe = services.catalog.getRecipe(recipeId);
  const updateUi = useConversationStore((s) => s.updateUi);
  const add = useCartStore((s) => s.add);
  const { ui } = exchange;
  const rows = kitRows(recipe, ui);
  const { count, total } = kitTotal(rows);
  const servings = ui.servings ?? recipe.baseServings;
  const detail = rows.find((r) => r.ingredient.id === ui.detailIngredient);
  const added = Boolean(ui.recipeAdded);

  const selection = kitLines(rows);
  const inCart = ui.recipeInCart ?? [];
  const changed = !added || kitLinesKey(selection) !== kitLinesKey(inCart);

  /**
   * Add (first time) or update (after editing): take out what this kit put in the cart before,
   * then add the current selection, and remember it. Quantities the user changed in the cart
   * itself are only reduced by what the kit had added, never below zero.
   */
  const addKit = () => {
    const cart = useCartStore.getState();
    for (const previous of inCart) {
      const ref = {
        productId: previous.productId,
        variantId: previous.variantId,
        preparation: previous.preparation,
      };
      const current = cart.lines.find((l) => lineKey(l) === lineKey(ref))?.quantity ?? 0;
      cart.setQuantity(ref, Math.max(0, current - previous.packs));
    }
    let failed = 0;
    const added: NonNullable<typeof ui.recipeInCart> = [];
    for (const line of selection) {
      const { packs, ...ref } = line;
      if (add(ref, packs) === "added") added.push(line);
      else failed += 1;
    }
    updateUi(exchange.id, {
      recipeAdded: true,
      recipeInCart: added,
      notice: failed
        ? `${failed} item${failed > 1 ? "s were" : " was"} out of stock and not added.`
        : undefined,
    });
  };

  if (ui.recipeClosed) {
    return (
      <button
        type="button"
        onClick={() => updateUi(exchange.id, { recipeClosed: false })}
        className="min-h-9 rounded-md px-3 py-[3px] text-base leading-normal font-semibold text-text"
        style={{ backgroundImage: TITLE_BADGE }}
      >
        Show {recipe.badge}
      </button>
    );
  }

  return (
    <section
      aria-label={`${recipe.title} kit`}
      data-testid="recipe-basket"
      className={PANEL_CLASS}
      style={PANEL_STYLE}
    >
      <header className="relative flex w-full flex-col items-center justify-center gap-2.5 px-10 pb-1">
        <h3
          className="rounded-md px-3 py-[3px] text-center text-base leading-normal font-semibold text-text"
          style={{ backgroundImage: TITLE_BADGE }}
        >
          {recipe.badge}
        </h3>
        <button
          type="button"
          onClick={() => updateUi(exchange.id, { recipeClosed: true, detailIngredient: null })}
          aria-label="Close recipe kit"
          className="absolute -top-1 -right-[4.5px]"
        >
          <Icon asset={ICONS.closeCircle} size={32} />
        </button>
        <div className="flex items-center gap-2 text-sm text-text sm:text-base">
          <span>{DIET_LABEL[recipe.diet]} · Serves</span>
          <QuantityStepper
            value={servings}
            min={1}
            max={12}
            label="servings"
            onChange={(n) => updateUi(exchange.id, { servings: n })}
          />
        </div>
      </header>
      <div className="relative flex w-full min-w-0 items-start gap-2.5">
        {detail ? (
          <IngredientDetail
            exchange={exchange}
            recipe={recipe}
            row={detail}
            readOnly={false}
            menuOpen={detailMenuOpen}
            onBack={() => updateUi(exchange.id, { detailIngredient: null })}
          />
        ) : (
          <ul className="flex min-w-0 flex-1 flex-col items-start">
            {rows.map((row, i) => (
              <IngredientRow
                key={row.ingredient.id}
                exchange={exchange}
                row={row}
                first={i === 0}
                readOnly={false}
                active={ui.activeIngredient === row.ingredient.id}
                onActivate={() => updateUi(exchange.id, { activeIngredient: row.ingredient.id })}
                onOpenDetail={() => updateUi(exchange.id, { detailIngredient: row.ingredient.id })}
              />
            ))}
          </ul>
        )}
      </div>
      {!detail && (
        <footer className="flex w-full flex-col items-center gap-2 border-t border-row-divider py-4">
          {added && !changed ? (
            <p
              role="status"
              data-testid="kit-in-cart"
              className="text-center text-base font-semibold text-success"
            >
              Kit in your cart. Tick or untick items to change it.
            </p>
          ) : (
            <Button
              size="block"
              onClick={addKit}
              disabled={count === 0 && !added}
              className="max-w-[400px]"
              data-testid="add-kit"
              aria-live="polite"
            >
              {added
                ? count === 0
                  ? "Remove kit from cart"
                  : `Update cart · ${count} ${count === 1 ? "item" : "items"} · ${formatMoney(total)}`
                : count === 0
                  ? "Select ingredients to add"
                  : `Add ${count} ${count === 1 ? "item" : "items"} · ${formatMoney(total)} to cart`}
            </Button>
          )}
          {ui.notice && (
            <p role="alert" className="text-center text-sm text-danger">
              {ui.notice}
            </p>
          )}
        </footer>
      )}
    </section>
  );
}
