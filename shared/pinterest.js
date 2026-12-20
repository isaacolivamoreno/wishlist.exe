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

export function giftCategory(pin) {
  const words = (pin.title + " " + (pin.description || "")).toLowerCase();
  const rules = [
    ["Clothing & style", /jewel|earring|necklace|bracelet|ring\b|shoe|sneaker|boot|loafer|shirt|sweater|bag\b|handbag|scarf|watch\b|outfit|clothing/],
    ["Home & living", /trinket|ornament|ceramic|pottery|candle|vase|lamp|decor|bowl|glassware|plant|planter|blanket|pillow|furniture|mirror/],
    ["Food & drink", /coffee|tea\b|matcha|mug|espresso|kitchen|baking|chocolate|snack|cooking/],
    ["Books & music", /book|novel|vinyl|record\b|album|turntable|instrument|guitar/],
    ["Tech", /headphone|earbud|keyboard|speaker|gadget|camera|console|electronics/],
    ["Art & hobbies", /craft|paint|sketch|journal|pen\b|knit|sew|crochet|embroid|fountain pen|art supply|puzzle|collectible/],
    ["Outdoors & fitness", /hiking|camping|backpack|running|bike\b|yoga|fitness|water bottle/],
    ["Experiences", /concert|workshop|museum|restaurant|class\b|spa\b|tickets|picnic|experience/],
  ];
  return rules.find(([, pattern]) => pattern.test(words))?.[0] || (pin.product ? "Other" : "");
}

function rgb(hex) {
  return [1, 3, 5].map(index => parseInt(hex.slice(index, index+2), 16));
}
function distance(a, b) {
  return rgb(a).reduce((total, value, index) => total + (value - rgb(b)[index]) ** 2, 0);
}

export function suggestPinTheme(pins, current) {
  const colors = [...new Set(pins.map(pin => pin.color?.toLowerCase()).filter(color => /^#[a-f0-9]{6}$/.test(color || "")))];
  if (!colors.length) return null;
  const accent = colors[0];
  const distinct = colors.find(color => distance(color, accent) > 1800);
  const preset = themes.reduce((best, candidate) => {
    const score = item => distance(accent, item.accent) + (distinct ? distance(distinct, item.secondary) : 0);
    return score(candidate) < score(best) ? candidate : best;
  }, themes[0]);
  return { id: preset.id, accent, secondary: distinct || preset.secondary, layout: current.layout, font: current.font || "auto" };
}
