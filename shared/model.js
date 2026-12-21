export const themes = [
  { id: "linen", name: "Original", description: "Textured bone, olive and charcoal", accent: "#63623c", secondary: "#73947d", paper: "#e9e3d8", text: "#26241f" },
  { id: "studio", name: "Studio", description: "Steel blue and cool ivory", accent: "#435b75", secondary: "#a4afb5", paper: "#e6e7e4", text: "#262e36" },
  { id: "bloom", name: "Bloom", description: "Dusty rose and warm paper", accent: "#924a62", secondary: "#c6a2a1", paper: "#f0e5df", text: "#412f3b" },
  { id: "midnight", name: "Midnight", description: "Dark terminal, soft green", accent: "#a7b889", secondary: "#a0a9b4", paper: "#262c31", text: "#e8e5d9" },
  { id: "heritage", name: "Heritage", description: "Tobacco, rust and oatmeal", accent: "#8f4c34", secondary: "#a9ad89", paper: "#e5d6c2", text: "#3c3029" },
];

export const palettes = [
  { name: "Olive & moss", accent: "#63623c", secondary: "#73947d" },
  { name: "Ocean & sand", accent: "#375eaa", secondary: "#dfbc6c" },
  { name: "Rose & peach", accent: "#a04474", secondary: "#f4ca82" },
  { name: "Olive & lilac", accent: "#66743b", secondary: "#d7a9f3" },
  { name: "Merlot & bone", accent: "#763c4c", secondary: "#d9c8ac" },
  { name: "Rust & sage", accent: "#8f4c34", secondary: "#a9ad89" },
  { name: "Ink & ice", accent: "#293b55", secondary: "#b9d8e6" },
  { name: "Violet & citrus", accent: "#6446a0", secondary: "#c9dc77" },
];

export const categories = ["Food & drink", "Art & hobbies", "Books & music", "Clothing & style", "Home & living", "Outdoors & fitness", "Tech", "Experiences", "Other"];
export const hobbies = ["Coffee & tea", "Cooking & baking", "Reading", "Music", "Art & crafts", "Photography", "Gaming", "Running", "Outdoors", "Plants", "Fashion", "Travel", "Collecting", "Fitness", "Home projects", "Film"];
export const giftTypes = ["Practical things", "Experiences", "Handmade gifts", "Secondhand finds", "Gift cards", "Sentimental gifts", "Surprise me"];
export const drinks = ["Coffee", "Tea", "Both", "Neither", "Something else"];
export const occasions = ["Everyday wishlist", "Birthday", "Holiday", "Housewarming", "Graduation", "Wedding", "Other"];
export const currencies = ["USD", "CAD", "EUR", "GBP", "AUD", "MXN", "JPY", "INR", "BRL", "NZD"];
export const budgets = [
  { id: "low", max: 25, title: "Under 25" },
  { id: "mid", max: 50, title: "25 to 50" },
  { id: "high", max: 100, title: "50 to 100" },
  { id: "splurge", max: Infinity, title: "100 and up" },
  { id: "any", title: "Any budget" },
];
export const kinds = ["Specific item", "Gift idea", "Experience"];
export const defaultProfile = {
  displayName: "", occasion: "Everyday wishlist", title: "", bio: "", currency: "USD",
  drink: "", food: "", hobbies: [], discogs: "", giftTypes: [], favorites: "", styleNotes: "",
  wants: "", avoid: "", sizes: "", favoriteColors: [], mood: [],
};
export const fonts = [
  { id: "auto", name: "Theme default", css: "" },
  { id: "instrument", name: "Instrument Sans", css: '"Instrument Sans Variable", sans-serif' },
  { id: "grotesk", name: "Space Grotesk", css: '"Space Grotesk Variable", sans-serif' },
  { id: "mono", name: "Space Mono", css: '"Space Mono", monospace' },
  { id: "serif", name: "Instrument Serif", css: '"Instrument Serif", serif' },
];
export const defaultTheme = { id: "linen", accent: themes[0].accent, secondary: themes[0].secondary, layout: "grid", font: "auto" };
export const minimumPasswordLength = 8;
export const draftSessionDays = 7;
export const defaultItem = { name: "", kind: "Gift idea", category: "Other", price: "", budget: "any", description: "", store: "", note: "", url: "", image: "", pin: null, priority: false };

export function priceLabel(amount, currency) {
  return new Intl.NumberFormat("en", { style: "currency", currency, minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 }).format(amount);
}

export function budgetFor(price) {
  const number = Number(price);
  if (price === "" || price == null || !Number.isFinite(number)) return "any";
  return budgets.find(budget => number < budget.max)?.id ?? "splurge";
}

export function budgetLabel(id, currency) {
  if (id === "low") return "Under " + priceLabel(25, currency);
  if (id === "mid") return priceLabel(25, currency) + " to " + priceLabel(50, currency);
  if (id === "high") return priceLabel(50, currency) + " to " + priceLabel(100, currency);
  if (id === "splurge") return priceLabel(100, currency) + " and up";
  return "Any budget";
}

export function contrastingInk(hex) {
  const channel = (index) => {
    const value = parseInt(hex.slice(index, index + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  return luminance > 0.179 ? "#141414" : "#ffffff";
}

export function themeStyles(theme) {
  const preset = themes.find(item => item.id === theme.id) || themes[0];
  const font = fonts.find(item => item.id === theme.font);
  return {
    ...(font?.css ? {"--heading":font.css} : {}),
    "--accent": theme.accent,
    "--accent-ink": contrastingInk(theme.accent),
    "--secondary": theme.secondary,
    "--secondary-ink": contrastingInk(theme.secondary),
    "--page": preset.paper,
    "--page-ink": preset.text,
  };
}

const suggestions = [
  { match: ["Coffee", "Both", "Coffee & tea"], name: "Coffee from a favorite local roaster", category: "Food & drink", description: "A bag of beans to try.", budget: "low" },
  { match: ["Tea", "Both", "Coffee & tea"], name: "A new loose-leaf tea", category: "Food & drink", description: "Something I can brew at home.", budget: "low" },
  { match: ["Cooking & baking"], name: "A specialty kitchen ingredient", category: "Food & drink", description: "Something fun to experiment with.", budget: "low" },
  { match: ["Reading"], name: "A book you think I would enjoy", category: "Books & music", description: "Tell me what made you think of me.", budget: "low" },
  { match: ["Music"], name: "A concert or record shop gift card", category: "Books & music", description: "Something to discover new music.", budget: "mid" },
  { match: ["Art & crafts", "Photography"], name: "Creative supplies", category: "Art & hobbies", description: "Something I can use for my next project.", budget: "mid" },
  { match: ["Outdoors", "Running", "Fitness"], name: "Useful gear for getting outside", category: "Outdoors & fitness", description: "Something small and practical for my next adventure.", budget: "mid" },
  { match: ["Plants"], name: "A small plant or beautiful planter", category: "Home & living", budget: "low", description: "Something green for my space." },
  { match: ["Gaming", "Film"], name: "A game or movie night", category: "Experiences", kind: "Experience", description: "Something fun to enjoy together.", budget: "mid" },
  { match: ["Fashion"], name: "A piece from a favorite shop", category: "Clothing & style", description: "Check my style and sizing notes first.", budget: "mid" },
  { match: ["Home projects"], name: "Something useful for a home project", category: "Home & living", description: "A small tool, storage solution or material for my next project.", budget: "mid" },
  { match: ["Collecting"], name: "A fun addition to my collection", category: "Art & hobbies", description: "Ask what I already have before choosing.", budget: "any" },
  { match: ["Experiences", "Travel"], name: "An experience to look forward to", category: "Experiences", kind: "Experience", description: "A class, a meal, a museum or a day out.", budget: "any" },
  { match: ["Practical things"], name: "An everyday upgrade", category: "Other", description: "See my notes about things I could use.", budget: "any" },
  { match: ["Gift cards"], name: "A gift card to a favorite place", category: "Other", description: "Check my favorite brands and places.", budget: "any" },
  { match: ["Handmade gifts"], name: "Something you made", category: "Art & hobbies", description: "A personal, handmade surprise.", budget: "any" },
  { match: ["Secondhand finds"], name: "A secondhand treasure", category: "Other", description: "Something with character from a thrift shop or local market.", budget: "low" },
  { match: ["Sentimental gifts"], name: "A note or keepsake", category: "Other", description: "Something that reminds you of a memory we share.", budget: "low" },
  { match: ["Surprise me"], name: "A little surprise you think I'd love", category: "Other", description: "Use my interests as inspiration.", budget: "any" },
];

export function suggestedGifts(profile) {
  const selected = new Set([profile.drink, ...profile.hobbies, ...profile.giftTypes]);
  return suggestions.filter(item => item.match.some(value => selected.has(value))).map(({ match, ...item }) => ({ ...defaultItem, ...item }));
}

export function quickGiftSuggestions(profile) {
  const matches = suggestedGifts(profile);
  return matches.length ? matches : suggestedGifts({ ...profile, giftTypes: ["Practical things", "Experiences", "Handmade gifts", "Gift cards"] });
}
