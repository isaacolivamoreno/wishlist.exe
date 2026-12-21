export class ApiError extends Error {
  constructor(status, message, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

export async function api(path, { method = "GET", body, signal } = {}) {
  const res = await fetch("/api" + path, {
    method, signal, credentials: "same-origin", cache: "no-store",
    ...(body !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  const result = await res.json().catch(() => null);
  const pinterest = path.startsWith("/pinterest/");
  const fallback = pinterest ? `Wishlist.exe received an unexpected response (HTTP ${res.status}). Retry loading your Pinterest boards.` : "Please try again.";
  if (!res.ok) throw new ApiError(res.status, result?.error || fallback, result || {});
  if (pinterest && (!result || typeof result !== "object")) throw new ApiError(res.status, fallback);
  return result || {};
}

export const photoUrl = id => id ? (id.startsWith("/demo/") ? id : "/api/images/" + encodeURIComponent(id)) : "";

export async function uploadPhoto(file) {
  if (!file?.type.startsWith("image/") || file.size > 20 * 1024 * 1024) throw new Error("Choose an image under 20 MB.");
  const bitmap = await createImageBitmap(file);
  try {
    const ratio = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    let quality = 0.85;
    let data = canvas.toDataURL("image/jpeg", quality).split(",")[1];
    while (data.length > 980000 && quality > 0.25) {
      quality -= 0.12;
      data = canvas.toDataURL("image/jpeg", quality).split(",")[1];
    }
    if (data.length > 1000000) throw new Error("That photo is too detailed. Try a smaller one.");
    const result = await api("/me/images", { method: "POST", body: { data } });
    return result.image;
  } finally {
    bitmap.close();
  }
}

export async function copyText(value) {
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(value); return true; } catch {}
  }
  const input = document.createElement("textarea");
  input.value = value;
  input.style.position = "fixed";
  input.style.opacity = "0";
  document.body.append(input);
  input.select();
  const done = document.execCommand("copy");
  input.remove();
  return done;
}

export function shareUrl(slug) {
  return new URL("/w/" + encodeURIComponent(slug), window.location.origin).href;
}
