/**
 * The one product-title rule, shared by confirmation options, search results, messages, cart,
 * checkout and recipe rows. A brand is shown once: never prepended when the product name already
 * carries it (case-, punctuation- and spacing-insensitive: "Amul" + "Amul Fresh Malai Paneer",
 * "Aashirvaad." + "aashirvaad atta", "MTR" + "Mtr Rava Idli Mix").
 */
type Titled = { name: string; brand?: string | undefined };

const words = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Brand without trailing punctuation ("Tata Sampann." → "Tata Sampann"). */
export function cleanBrand(brand: string): string {
  return brand.replace(/[\s.,;:]+$/u, "").trim();
}

/** True when the name already contains the brand as whole words. */
export function nameHasBrand({ name, brand }: Titled): boolean {
  if (!brand) return true;
  const b = words(brand);
  return !b || ` ${words(name)} `.includes(` ${b} `);
}

/**
 * "Amul Fresh Malai Paneer" (brand already in the name), "India Gate Basmati rice" (brand
 * prepended). `brandPosition: "after"` gives the cart's "Basmati rice · India Gate".
 */
export function productTitle(
  product: Titled,
  { brandPosition = "before" }: { brandPosition?: "before" | "after" } = {},
): string {
  if (!product.brand || nameHasBrand(product)) return product.name;
  const brand = cleanBrand(product.brand);
  return brandPosition === "after" ? `${product.name} · ${brand}` : `${brand} ${product.name}`;
}
