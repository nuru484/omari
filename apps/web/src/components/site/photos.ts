import cutApp from "@/assets/site/cut-app.webp";
import cutOwner from "@/assets/site/cut-owner.webp";
import cutSteps from "@/assets/site/cut-steps.webp";
import cutTrust from "@/assets/site/cut-trust.webp";
import clothes from "@/assets/site/seller-clothes.jpg";
import fruit from "@/assets/site/seller-fruit.jpg";
import market from "@/assets/site/seller-market.jpg";
import pair from "@/assets/site/seller-pair.jpg";
import shop from "@/assets/site/seller-shop.jpg";
import street from "@/assets/site/seller-street.jpg";
import tomatoes from "@/assets/site/seller-tomatoes.jpg";
import stepSell from "@/assets/site/step-sell.webp";
import stepShop from "@/assets/site/step-shop.webp";

/*
 * STOCK PHOTOGRAPHS (19 December 2026). The people pictured are not Omari
 * customers and the site never says they are: these are free-licence
 * pictures from Pexels (pexels.com/license), standing in until the client
 * has photographs of shops that use Omari. Replace a file in
 * src/assets/site and its line here; nothing else names them.
 */
export const PHOTOS = {
  clothes: {
    alt: "A trader carrying clothes to sell, smiling on a phone call",
    from: "https://www.pexels.com/photo/smiling-man-holds-clothing-while-talking-on-phone-33715085/",
    src: clothes,
  },
  fruit: {
    alt: "A trader smiling at her fruit stall",
    from: "https://www.pexels.com/photo/young-woman-selling-fresh-fruits-in-nigeria-market-37323281/",
    src: fruit,
  },
  market: {
    alt: "A trader at her fruit stall, looking at her phone",
    from: "https://www.pexels.com/photo/woman-in-orange-dress-using-smartphone-at-market-34523114/",
    src: market,
  },
  pair: {
    alt: "Two food sellers in aprons laughing together behind their counter",
    from: "https://www.pexels.com/photo/12268585/",
    src: pair,
  },
  shop: {
    alt: "A shopkeeper among his goods, using his phone",
    from: "https://www.pexels.com/photo/man-in-traditional-attire-using-smartphone-indoors-39916918/",
    src: shop,
  },
  street: {
    alt: "A trader smiling beside her goods at a street market",
    from: "https://www.pexels.com/photo/smiling-woman-in-abuja-street-market-setting-34107694/",
    src: street,
  },
  tomatoes: {
    alt: "A trader behind bowls of tomatoes, holding up her phone",
    from: "https://www.pexels.com/photo/a-woman-taking-a-picture-of-tomatoes-in-a-market-27926809/",
    src: tomatoes,
  },
} as const;

export type Photo = (typeof PHOTOS)[keyof typeof PHOTOS];

/** The same photographs with the background taken away, to stand on colour. */
export const CUTOUTS = {
  /* The app's own Home screen, of the demonstration shop, set in a stock photograph. */
  app: {
    alt: "A hand holding a phone with the Omari app open: today's sales, mobile money, cash, and what is running low",
    src: cutApp,
  },
  /* Drawn by an image generator for Omari: nobody real is pictured. */
  owner: {
    alt: "A business owner in glasses smiling at her tablet",
    src: cutOwner,
  },
  /* Mirrored. Her phone holds the app's own first screen; the next two are laid over it. */
  steps: {
    alt: "A woman smiling and pointing at her phone, which shows the steps of opening a shop in the Omari app",
    src: cutSteps,
  },
  trust: {
    alt: "A man in a checked shirt and a tie giving a thumbs up",
    src: cutTrust,
  },
} as const;

/** The app's second and third steps, cut to the screen of the phone in `steps`. */
export const STEP_SCREENS = [stepShop, stepSell] as const;

export type Cutout = (typeof CUTOUTS)[keyof typeof CUTOUTS];
