import { themes } from "./model.js";

export function pinUrl(id) {
  return "https://www.pinterest.com/pin/" + id + "/";
}

export function parsePinLink(value) {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || !/(^|\.)pinterest\.com$/.test(url.hostname) || url.username || url.password) return null;
    const match = url.pathname.match(/^\/pin\/(\d{1,24})\/?$/);
    return match ? { id: match[1], image: "", color: "" } : null;
  } catch {
    return null;
  }
}

const giftRules = [
  ["Jewelry & accessories", "Clothing & style", /\b(?:jewel(?:ry|lery)|earrings?|necklaces?|bracelets?|rings?|pendants?|watches?|charms?)\b/],
  ["Shoes", "Clothing & style", /\b(?:shoes?|sneakers?|boots?|loafers?|heels?|sandals?|flats?)\b/],
  ["Clothing & bags", "Clothing & style", /\b(?:shirts?|tees?|t-shirts?|sweaters?|bags?|handbags?|scarves?|scarfs?|outfits?|clothing|jackets?|dresses?|pants|hoodies?)\b/],
  ["Trinkets & collectibles", "Home & living", /\b(?:trinkets?|ornaments?|figurines?|keychains?|collectibles?|miniatures?|knick.knacks?)\b/],
  ["Coffee, tea & treats", "Food & drink", /\b(?:coffee|teas?|matcha|mugs?|espresso|chocolate|snacks?|cooking|baking|kitchen)\b/],
  ["Home & decor", "Home & living", /\b(?:ceramics?|pottery|candles?|vases?|lamps?|decor|bowls?|glassware|plants?|planters?|blankets?|pillows?|furniture|mirrors?)\b/],
  ["Books & music", "Books & music", /\b(?:books?|novels?|vinyl|records?|albums?|turntables?|instruments?|guitars?)\b/],
  ["Tech & gadgets", "Tech", /\b(?:headphones?|earbuds?|keyboards?|speakers?|gadgets?|cameras?|consoles?|electronics)\b/],
  ["Arts & hobbies", "Art & hobbies", /\b(?:crafts?|paint(?:ing)?|sketch(?:book)?s?|journals?|pens?|knit(?:ting)?|sew(?:ing)?|crochet|embroidery|art supplies|puzzles?)\b/],
  ["Outdoor & fitness gear", "Outdoors & fitness", /\b(?:hiking|camping|backpacks?|running|bikes?|yoga|fitness|water bottles?)\b/],
  ["Experiences", "Experiences", /\b(?:concerts?|workshops?|museums?|restaurants?|classes|spa|tickets?|picnics?|experiences?)\b/],
];

export function giftSuggestion(pin) {
  const words = [pin.title, pin.description, pin.altText].filter(Boolean).join(" ").toLowerCase();
  const match = giftRules.find(([, , pattern]) => pattern.test(words));
  if (match) return { label: match[0], category: match[1] };
  return pin.product ? { label: "Product find", category: "Other" } : null;
}

export function giftCategory(pin) {
  return giftSuggestion(pin)?.category || "";
}

function rgb(hex) {
  return [1, 3, 5].map(index => parseInt(hex.slice(index, index+2), 16));
}
function distance(a, b) {
  return rgb(a).reduce((total, value, index) => total + (value - rgb(b)[index]) ** 2, 0);
}

export function pinColors(pins) {
  return [...new Set(pins.map(pin => pin.color?.toLowerCase()).filter(color => /^#[a-f0-9]{6}$/.test(color || "")))].slice(0, 6);
}

export function suggestPinTheme(pins, current) {
  const colors = pinColors(pins);
  if (!colors.length) return null;
  const accent = colors[0];
  const distinct = colors.find(color => distance(color, accent) > 1800);
  const preset = themes.reduce((best, candidate) => {
    const score = item => 6 * distance(accent, item.accent) + (distinct ? distance(distinct, item.secondary) : 0);
    return score(candidate) < score(best) ? candidate : best;
  }, themes[0]);
  return { id: preset.id, accent, secondary: distinct || preset.secondary, layout: current.layout, font: current.font || "auto" };
}
