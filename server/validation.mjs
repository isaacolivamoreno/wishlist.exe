import { budgets, budgetFor, categories, currencies, defaultProfile, defaultTheme, drinks, giftTypes, kinds, occasions, themes, fonts, minimumPasswordLength } from "../shared/model.js";

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function object(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new HttpError(400, "Please provide valid details.");
  return value;
}

export function text(value, max, label, required = false) {
  if (value == null && !required) return "";
  if (typeof value !== "string") throw new HttpError(400, label + " must be text.");
  const clean = value.trim();
  if (required && !clean) throw new HttpError(400, "Enter " + label.toLowerCase() + ".");
  if (clean.length > max) throw new HttpError(400, label + " is too long.");
  return clean;
}

function choice(value, options, label) {
  if (!options.includes(value)) throw new HttpError(400, "Choose a valid " + label + ".");
  return value;
}

export function slug(value) {
  const clean = text(value, 32, "Wishlist link", true).toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{2,31}$/.test(clean) || clean.endsWith("-") || ["example", "admin", "api", "help", "support", "wishlist", "login", "signup"].includes(clean)) {
    throw new HttpError(400, "Choose a link with 3 to 32 letters, numbers or hyphens.");
  }
  return clean;
}

export function password(value) {
  if (typeof value !== "string" || value.length < minimumPasswordLength || value.length > 128) {
    throw new HttpError(400, "Use a password between " + minimumPasswordLength + " and 128 characters.");
  }
  return value;
}

export function profile(value, ownsImage) {
  const input = object(value);
  const output = { ...defaultProfile };
  for (const [key, limit] of Object.entries({ displayName: 60, title: 80, bio: 500, food: 300, favorites: 350, styleNotes: 350, wants: 500, avoid: 350, sizes: 300 })) {
    output[key] = text(input[key], limit, key === "displayName" ? "Your name" : key, key === "displayName");
  }
  output.occasion = choice(input.occasion || defaultProfile.occasion, occasions, "occasion");
  output.currency = choice(input.currency || "USD", currencies, "currency");
  output.drink = input.drink ? choice(input.drink, drinks, "drink") : "";
  if (!Array.isArray(input.hobbies) || input.hobbies.length > 12) throw new HttpError(400, "Choose up to 12 interests.");
  output.hobbies = [...new Set(input.hobbies.map(value => text(value, 40, "Interest", true)))];
  if (input.discogs && output.hobbies.includes("Music")) {
    try {
      const url = new URL(text(input.discogs, 500, "Discogs link"));
      if (url.protocol !== "https:" || !/(^|\.)discogs\.com$/.test(url.hostname) || url.username || url.password) throw new Error();
      output.discogs = url.href;
    } catch { throw new HttpError(400, "Use a valid HTTPS Discogs profile or wantlist link."); }
  }
  if (!Array.isArray(input.giftTypes) || input.giftTypes.length > giftTypes.length) throw new HttpError(400, "Choose valid gift types.");
  output.giftTypes = [...new Set(input.giftTypes.map(value => choice(value, giftTypes, "gift type")))];
  if (input.favoriteColors !== undefined && (!Array.isArray(input.favoriteColors) || input.favoriteColors.length > 6)) throw new HttpError(400, "Choose up to six favorite colors.");
  output.favoriteColors = [...new Set((input.favoriteColors || []).map(color))];
  if (!Array.isArray(input.mood) || input.mood.length > 6) throw new HttpError(400, "Add up to six inspiration photos.");
  output.mood = input.mood.map(value => {
    const entry = object(value);
    const pin = validatePin(entry.pin);
    return { image: imageId(entry.image, ownsImage, !pin), pin, caption: text(entry.caption, 80, "Caption") };
  });
  return output;
}

function color(value) {
  if (typeof value !== "string" || !/^#[a-f\d]{6}$/i.test(value)) throw new HttpError(400, "Choose a valid color.");
  return value.toLowerCase();
}

export function theme(value) {
  const input = object(value);
  return {
    id: choice(input.id || defaultTheme.id, themes.map(item => item.id), "theme"),
    accent: color(input.accent),
    secondary: color(input.secondary),
    layout: choice(input.layout || "grid", ["grid", "list"], "layout"),
    font: choice(input.font || "auto", fonts.map(font=>font.id), "font"),
  };
}

function link(value) {
  const clean = text(value, 1500, "Product link");
  if (!clean) return "";
  try {
    const url = new URL(clean);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) throw new Error();
    return url.href;
  } catch {
    throw new HttpError(400, "Use a full http or https product link.");
  }
}

function imageId(value, ownsImage, required = false) {
  if (!value && !required) return "";
  if (typeof value !== "string" || !/^[a-f0-9-]{36}$/.test(value) || !ownsImage(value)) throw new HttpError(400, "Choose an image from your own wishlist.");
  return value;
}


function validatePin(value) {
  if (!value) return null;
  const input = object(value);
  if (typeof input.id !== "string" || !/^\d{1,24}$/.test(input.id)) throw new HttpError(400, "Choose a valid Pinterest pin.");
  let image = "";
  if (input.image) {
    try {
      const url = new URL(text(input.image, 1200, "Pin image"));
      if (url.protocol !== "https:" || url.hostname !== "i.pinimg.com" || url.username || url.password) throw new Error();
      image = url.href;
    } catch { throw new HttpError(400, "Choose a valid Pinterest image."); }
  }
  return { id: input.id, image, color: input.color ? color(input.color) : "" };
}

export function item(value, ownsImage) {
  const input = object(value);
  let price = null;
  if (input.price !== null && input.price !== undefined && input.price !== "") {
    price = Number(input.price);
    if (!Number.isFinite(price) || price < 0 || price > 1000000) throw new HttpError(400, "Enter a valid price.");
  }
  return {
    name: text(input.name, 120, "Gift name", true),
    kind: choice(input.kind, kinds, "gift type"),
    category: choice(input.category, categories, "category"),
    price,
    budget: price !== null ? budgetFor(price) : choice(input.budget, budgets.map(budget => budget.id), "budget"),
    description: text(input.description, 500, "Gift details"),
    store: text(input.store, 80, "Store"),
    note: text(input.note, 160, "Size or note"),
    url: link(input.url),
    image: imageId(input.image, ownsImage),
    pin: validatePin(input.pin),
    priority: Boolean(input.priority),
  };
}
