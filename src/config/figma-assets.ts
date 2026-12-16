import catalogImages from "./catalog-images.generated.json";

/*
 * SHOWCASE SUBSTITUTION (see SNAPSHOT.md). Production points these entries at Figma exports,
 * supplied packshots, illustrations and Lottie files that are not distributed with this
 * snapshot. Here every such path resolves to one neutral placeholder; keys, dimensions and
 * Figma node references are unchanged. The ProductShell icons under /icons are the originals.
 */
const SHOWCASE_PLACEHOLDER = "/catalog/placeholder.svg";

/**
 * Registry of original visual assets.
 *
 * - Figma exports live in /public/figma, named by their Figma
 *   image/vector hash, so an asset shared by several frames is stored once. `node` is a
 *   representative source node.
 * - Owner-supplied catalog photography (design-reference/supplied-assets) is optimised into
 *   /public/catalog by scripts/optimize-supplied-assets.mjs; see catalog-images.generated.json.
 *
 * Nothing here is redrawn, substituted or generated. See docs/asset-inventory.md.
 */
export type ImageAsset = { src: string; width: number; height: number; node?: string };

const asset = (file: string, width: number, height: number, node: string): ImageAsset => ({
  src: SHOWCASE_PLACEHOLDER, // production: `/figma/${file}`
  width,
  height,
  node,
});

export const ICONS = {
  deliveryEstimate: asset("938710acba4da77b.svg", 12.0833, 16.2501, "1:1171"),
  chevronDown: asset("a0102b85491108f5.svg", 16, 16, "1:1175"),
  user: asset("b74d81f0cda878cf.svg", 24, 24, "1:1180"),
  basketWhite: asset("fba099a03a880028.svg", 24, 24, "1:1186"),
  basketDark: asset("2b73594849fd35c2.svg", 28, 28, "1:1231"),
  waveform: asset("2c4504e580f9cd02.svg", 24, 24, "1:1204"),
  stop: asset("6fd3e93df8fb4a56.svg", 16, 16, "1:1220"),
  /**
   * Not a Figma export: the design has no microphone glyph. Drawn locally in the Figma icon
   * convention (24 box, white 1.5 stroke, round caps) so "tap to speak" reads as a microphone.
   */
  microphone: { src: "/icons/microphone.svg", width: 24, height: 24, node: "local" },
  loading: asset("53915ed71b206887.svg", 16, 16, "1:547"),
  speaker: asset("4c47c108f760d154.svg", 24, 24, "1:632"),
  plus: asset("d12783aebaae8332.svg", 28, 28, "1:1228"),
  sparkle: asset("949416eca5d8155b.svg", 28, 28, "1:1241"),
  /**
   * Updated "Try Saying" CTA glyph (voice waveform), owner-supplied Figma WEB-PAGES file, section
   * 1174:5390: exact SVG exports of 1175:5408 (dark, on light buttons) and 1175:5440 (white, on
   * dark buttons). Copies in design-reference/supplied-assets/web-pages-1174-5390.
   */
  trySayingDark: { src: "/icons/try-saying-dark.svg", width: 16, height: 16, node: "1175:5408" },
  trySayingLight: { src: "/icons/try-saying-light.svg", width: 16, height: 16, node: "1175:5440" },
  arrowUpRightDark: asset("e4f3196cf0edd4c3.svg", 16, 16, "1:1271"),
  arrowUpRightLight: asset("0d1d9988a0cc98fa.svg", 16, 16, "1:1400"),
  assistantSparkle: asset("8f977dad0e9079b5.svg", 24, 24, "1:701"),
  productDivider: asset("edacda17c3974283.svg", 200, 1, "1:724"),
  star: asset("cc887b1aaed08ec4.svg", 11, 11, "1:732"),
  minus: asset("75fa3a005e183837.svg", 16, 16, "1:881"),
  plusSmall: asset("9bdc87fcefcc326d.svg", 16, 16, "1:885"),
  checkCircle: asset("4a2099a960ace27a.svg", 24, 24, "1:1121"),
  playRight: asset("239cd89be490cb8f.svg", 12, 12, "1:1128"),
  substitutionArrow: asset("96dcb0dbe51717d5.svg", 18.667, 20, "1:2252"),
  confirmCheck: asset("83ffbbaa5fea836a.svg", 24, 24, "1:2475"),
  carouselPrev: asset("29a5462f817b62b3.svg", 16.941, 16.941, "1:2480"),
  carouselNext: asset("e4c9038f61aa82b4.svg", 16.941, 16.941, "1:2528"),
  optionDivider: asset("9709d0069efbc1f0.svg", 0, 0, "1:2487"),
  sectionPointer: asset("de156ffd80e7e8ca.svg", 0, 0, "1:2536"),
  reviewChevrons: asset("fec20dbe3c23a7fa.svg", 24, 24, "1:2374"),
  popoverTail: asset("0b3e28be51c09320.svg", 17.964, 12.575, "1:2123"),
  checkboxCheck: asset("4b7c759f062d2678.svg", 14, 14, "I1:2649;1097:63925"),
  selectChevron: asset("290c4f63c86b14b4.svg", 16, 16, "1:2660"),
  detailArrowActive: asset("e54224c7822a6e2b.svg", 16.667, 10, "1:2663"),
  detailArrow: asset("ff94586d48f259f2.svg", 16.667, 10, "1:2682"),
  closeCircle: asset("ac82109eb8493792.svg", 32, 32, "1:2640"),
  breadcrumbBack: asset("cacdd21bc3088687.svg", 24, 24, "1:3138"),
  menuCheck: asset("49c1a996b682edcf.svg", 20, 20, "1:3161"),
  checkoutBasket: asset("06a96cfb70168831.svg", 24, 24, "1:3244"),
  guestUser: asset("44ebd58ef5b2f484.svg", 24, 24, "1:3260"),
  login: asset("381a7a95ca256f85.svg", 24, 24, "1:3269"),
  currentLocation: asset("92660dee98f27dc7.svg", 24, 24, "1:3291"),
  ruleShort: asset("ae4c18614cc7d6ea.svg", 101, 1, "1:3298"),
  countryChevron: asset("f3669944d602d38a.svg", 16, 16, "1:3317"),
  basketGreen: asset("ab2166db1c521e4e.svg", 24, 24, "1:3330"),
  info: asset("d80f20afec74944f.svg", 20, 20, "1:3399"),
  deliveryTruck: asset("77a1162cfcdf4710.svg", 24, 24, "1:3479"),
  arrowRightBrand: asset("75514e5a3763d98b.svg", 10, 6, "1:3551"),
} as const;

export const DECORATIONS = {
  cardPatternSambar: asset("e645316ec23007e1.svg", 406, 187.842, "1:1287"),
  cardPatternSnacks: asset("6cb308d389abcfad.svg", 406, 187.842, "1:1527"),
} as const;

export const IMAGES = {
  groceryBackdrop: {
    src: SHOWCASE_PLACEHOLDER,
    width: 1086,
    height: 1448,
    node: "1:1158",
  },
  puja: asset("6f7d079a9322eb38.png", 1122, 1402, "1:1261"),
  recipeIllustration: asset("0ac65a7e14b45cf8.png", 928, 1232, "1:1389"),
  restockIllustration: asset("9ada9466f8ef1815.png", 1125, 1398, "1:1403"),
  snackPrimary: asset("71536112a2e72436.png", 1200, 1658, "1:1513"),
  snackSecondary: asset("647c6753ae48db4b.png", 980, 980, "1:1514"),
  snackAccent: asset("940681de190cbc9e.png", 980, 980, "1:1629"),
  protein: asset("c5d186a9f7d366f2.png", 1024, 1024, "1:1643"),
  cleaning: asset("0cab563d2d4757cf.jpg", 1064, 1596, "1:1644"),
  aavinMilk: asset("f3abc60338573134.png", 1600, 1640, "1:709"),
  aavinMilkOutOfStock: asset("f1b5e838ca373b1c.png", 1000, 1024, "1:2236"),
  amulMilk: asset("fbe1c7d0886bee9f.png", 1920, 1920, "1:2255"),
  boost: asset("f0ddf9ed8fa08ae1.png", 1024, 1024, "1:737"),
  milkTypeGreen: asset("1d0af1a2a3a0b104.png", 500, 500, "1:2130"),
  milkTypePurple: asset("3c07a4b874b2b71d.png", 1600, 1640, "1:2136"),
  rice: asset("39ea873499b92c5d.png", 854, 1280, "1:2484"),
  chicken: asset("01004c6ff4748f35.png", 1536, 1024, "1:2665"),
  onions: asset("eb0ea64d3798c7c9.png", 1536, 1024, "1:2684"),
  biryaniMasala: asset("e6c5bd40adda2086.png", 1774, 887, "1:2706"),
  curd: asset("9db66dfa09dd2a1f.png", 1536, 1024, "1:2729"),
  basmatiRice: asset("f64ea63af7f4a65a.png", 1024, 512, "1:2753"),
  sunflowerOil: asset("0d85619f7d9c5c14.png", 683, 1024, "1:2777"),
  beverages: asset("3d69d6a92b1eb112.png", 736, 736, "1:3549"),
  savingsHands: asset("4ef8a49238c7640e.png", 4096, 2458, "1:3426"),
} as const;

/**
 * Animations. The confetti GIF exported from Figma (1:3428, d2677c78616bfba0.gif) is replaced on
 * the web by the owner-supplied Lottie of the same composition (1080×315, 30 fps, 150 frames).
 * Order success uses the supplied LT-06 Lottie (BRAND_ANIMATIONS.orderSuccess); its GIF is no
 * longer referenced.
 */
export const ANIMATIONS = {
  savingsConfetti: {
    src: SHOWCASE_PLACEHOLDER,
    width: 1080,
    height: 315,
    node: "1:3428",
  },
  savingsConfettiFallback: asset("d2677c78616bfba0.gif", 1080, 315, "1:3428"),
} as const;

/**
 * Branded animations rendered by <BrandAnimation> (supplied animation package
 * design-reference/supplied-assets/lottie-expansion, v1.0.0; JSON copied unchanged, SHA-256 as
 * in its animation-manifest.json). Stills are the original artwork: the logo / glyph SVGs the
 * app already ships, and the exact final frame of the supplied success GIF.
 */
export const BRAND_ANIMATIONS = {
  /** LT-01 desktop (≥ md): 866×158 = 2× the 433×79 logo box; 0.9 s, once. */
  splash: {
    lottie: SHOWCASE_PLACEHOLDER,
    still: SHOWCASE_PLACEHOLDER,
    width: 433,
    height: 79,
  },
  /** LT-01 mobile: 628×116 = 2× the 314×58 logo box; 0.9 s, once. */
  splashMobile: {
    lottie: SHOWCASE_PLACEHOLDER,
    still: SHOWCASE_PLACEHOLDER,
    width: 314,
    height: 58,
  },
  /** LT-02: 48×48 with the 24-unit waveform at 2× → 44px box = the 22px glyph. Loops. */
  voiceListening: {
    lottie: SHOWCASE_PLACEHOLDER,
    still: ICONS.waveform.src,
    width: 48,
    height: 48,
  },
  /** LT-03: 44×44 with the 24-unit basket at (10,10); 0.6 s, once per count increase. */
  cartAdd: {
    lottie: SHOWCASE_PLACEHOLDER,
    still: ICONS.basketWhite.src,
    width: 44,
    height: 44,
  },
  /** LT-06: 512×512, 3 s at 30 fps, once, holds frame 89. Still = supplied GIF's final frame. */
  orderSuccess: {
    lottie: SHOWCASE_PLACEHOLDER,
    still: SHOWCASE_PLACEHOLDER,
    width: 512,
    height: 512,
  },
  /**
   * Vendor bust from the supplied illustration design-reference/supplied-assets/7923348.ai
   * (paths extracted unmodified by scripts/build-vendor-face.py): 104×110, transparent, 5 s loop
   * at 30 fps (head tilt, brow lift, mustache twitch, blinks); the lower edge fades through a
   * radial alpha mask on the body only. Still = the same paths and mask as an SVG (= rest frame).
   */
  vendorFace: {
    lottie: SHOWCASE_PLACEHOLDER,
    still: SHOWCASE_PLACEHOLDER,
    width: 104,
    height: 110,
  },
} as const satisfies Record<string, import("@/components/ui/brand-animation").AnimationAsset>;

export type CatalogSlug = keyof typeof catalogImages;

/** Optimised owner-supplied catalog photo. */
export function catalogImage(slug: CatalogSlug): ImageAsset {
  const entry = catalogImages[slug];
  return { src: entry.src, width: entry.width, height: entry.height };
}
