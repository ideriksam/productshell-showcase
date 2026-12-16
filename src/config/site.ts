/** Public identity used by metadata, the manifest, structured data and the social image. */
export const SITE = {
  name: "ProductShell",
  url: "https://productshell.com",
  title: "ProductShell — A new way to shop for groceries",
  description:
    "Speak or type your grocery list, discover ingredients and build your cart through conversation.",
  tagline: "A new way to shop for groceries",
  locale: "en_IN",
  themeColor: "#ff5543",
} as const;

/**
 * Only the production deployment is indexed. Local, development and preview builds (including
 * `next start` on a laptop) are noindex.
 */
export function isIndexable(): boolean {
  return process.env.VERCEL_ENV === "production";
}
