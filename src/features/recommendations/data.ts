import { DECORATIONS, IMAGES, type ImageAsset } from "@/config/figma-assets";

/** Absolutely positioned, cropped artwork exactly as Figma places it (px within the card). */
export type CardArt = {
  image: ImageAsset;
  box: { left: string; top: string; width: string; height: string };
  /** The image inside the box (percentages of the box), from Figma's crop transform. */
  crop?: { left: string; top: string; width: string; height: string };
  opacity?: number;
  shadow?: string;
};

export type Recommendation = {
  id: string;
  badge: string;
  title: string;
  description: string;
  /** Utterance sent when "Try saying" is pressed. */
  utterance: string;
  tone: "light" | "dark";
  button: "white" | "dark";
  background: string;
  /** Fill painted ABOVE the artwork (Figma fill order on 1:1253 / 1:1640). */
  overlay?: string;
  art: CardArt[];
  pattern?: ImageAsset;
  descriptionWidth?: number;
};

const RED = "linear-gradient(87.237deg, #fc322b 4.3%, #ff4b45 46.67%, #fd827e 96.89%)";
const OVERLAY = "linear-gradient(90deg, rgba(65, 60, 65, 0.24), rgba(65, 60, 65, 0.24))";

/** Figma 1:1158 (slide 1) and 1:1409 (slide 2). Copy is verbatim. */
export const RECOMMENDATION_SLIDES: Recommendation[][] = [
  [
    {
      id: "puja",
      badge: "SEASONAL",
      title: "Puja Essentials",
      description: "Fresh flowers & pooja items.",
      utterance: "Fresh flowers and pooja items",
      tone: "light",
      button: "white",
      background: "#ffffff",
      overlay: `${OVERLAY}, linear-gradient(91.64deg, #ff7fff 2.24%, #ff8bff 51.37%, rgba(255, 202, 255, 0) 70.75%)`,
      art: [
        { image: IMAGES.puja, box: { left: "49.98%", top: "0", width: "49.23%", height: "100%" } },
      ],
    },
    {
      id: "sambar",
      badge: "RECIPE KIT",
      title: "Sunday Sambar",
      description: "All ingredients for 4.",
      utterance: "Sambar vegetables for 4 people",
      tone: "light",
      button: "white",
      background: RED,
      pattern: DECORATIONS.cardPatternSambar,
      art: [
        {
          image: IMAGES.recipeIllustration,
          box: { left: "203.33px", top: "27px", width: "108px", height: "182px" },
          crop: { left: "-21.52%", top: "-5.95%", width: "140.61%", height: "111.09%" },
        },
      ],
    },
    {
      id: "morning",
      badge: "QUICK RESTOCK",
      title: "Morning Usuals",
      description: "Milk, bread & eggs.",
      utterance: "Milk, bread and eggs",
      tone: "dark",
      button: "dark",
      background: "linear-gradient(87.96deg, #e8e2d7 3.76%, #f6f3ef 31.04%, #f6f3ef 98.36%)",
      art: [
        {
          image: IMAGES.restockIllustration,
          box: { left: "177px", top: "-40px", width: "200.106px", height: "199px" },
          crop: { left: "-5.52%", top: "-26.19%", width: "109.94%", height: "137.38%" },
        },
      ],
    },
  ],
  [
    {
      id: "snacks",
      badge: "MOVIE NIGHT",
      title: "Weekend Snacks",
      description: "Chips, popcorn & cold drinks.",
      utterance: "Chips and snacks for movie night",
      tone: "light",
      button: "white",
      background: RED,
      pattern: DECORATIONS.cardPatternSnacks,
      art: [
        {
          image: IMAGES.snackPrimary,
          box: { left: "206px", top: "-29px", width: "184px", height: "254px" },
          opacity: 0.31,
        },
        {
          image: IMAGES.snackSecondary,
          box: { left: "226px", top: "35px", width: "57.488px", height: "138px" },
          crop: { left: "-78.55%", top: "0", width: "253.23%", height: "105.49%" },
          shadow: "0 4px 4px #00000040",
        },
        {
          image: IMAGES.snackAccent,
          box: { left: "239px", top: "46px", width: "151px", height: "151px" },
        },
      ],
    },
    {
      id: "protein",
      badge: "HEALTHY",
      title: "High Protein Diet",
      description: "Paneer, eggs & almonds.",
      utterance: "Paneer, eggs and protein",
      tone: "light",
      button: "dark",
      background: "linear-gradient(87.96deg, #308956 3.76%, #459367 31.04%, #8ab59c 98.36%)",
      art: [
        {
          image: IMAGES.protein,
          box: { left: "209px", top: "5px", width: "148px", height: "150px" },
          crop: { left: "-8.98%", top: "-6.83%", width: "117.84%", height: "116.5%" },
        },
      ],
    },
    {
      id: "cleaning",
      badge: "CLEANING",
      title: "Monthly Cleaning",
      description: "Dishwash, floor cleaner & sponges.",
      utterance: "Dishwash, floor cleaner and sponges",
      tone: "light",
      button: "white",
      descriptionWidth: 268,
      background: "#ffffff",
      overlay: `${OVERLAY}, linear-gradient(91.64deg, #266cff 2.24%, #6696fc 51.37%, rgba(0, 82, 255, 0) 70.75%)`,
      art: [
        {
          image: IMAGES.cleaning,
          box: { left: "0", top: "0", width: "100%", height: "100%" },
          crop: { left: "37.45%", top: "-28.98%", width: "70.03%", height: "142.26%" },
        },
      ],
    },
  ],
];

export const GREETING_CHIPS = [
  "Sambar vegetables for 4 people",
  "Biryani chicken and masala",
  "Onion, tomato, and coriander",
] as const;
