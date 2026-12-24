/** GIFs up to this size are stored as they are, so they stay animated. */
export const MAX_KEPT_GIF_BYTES = 1024 * 1024;

async function gifDataUrl(file: File): Promise<string | null> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== "GIF8") return null;
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:image/gif;base64,${btoa(binary)}`;
}

/**
 * Native client-side WebP image compression helper.
 * Compresses an image file locally in the browser using createImageBitmap and Canvas.
 * Proportionally scales dimensions bounded to maxDim (default 1280px).
 * Encodes to WebP (quality 0.65), falling back to JPEG if WebP is unsupported.
 * Small GIFs are returned unchanged.
 * Returns a data URI string: "data:image/webp;base64,..."
 */
export async function compressImageToWebP(
  file: File,
  maxDim = 1280,
  quality = 0.65,
): Promise<string> {
  if (file.type === "image/gif" && file.size <= MAX_KEPT_GIF_BYTES) {
    const original = await gifDataUrl(file);
    if (original) return original;
  }

  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    bmp = await createImageBitmap(file);
  }

  try {
    let width = bmp.width;
    let height = bmp.height;

    if (
      !width ||
      !height ||
      width <= 0 ||
      height <= 0 ||
      !Number.isFinite(width) ||
      !Number.isFinite(height)
    ) {
      throw new Error("Invalid image dimensions");
    }

    if (width > maxDim || height > maxDim) {
      if (width >= height) {
        height = Math.round((height * maxDim) / width);
        width = maxDim;
      } else {
        width = Math.round((width * maxDim) / height);
        height = maxDim;
      }
    }

    width = Math.max(1, width);
    height = Math.max(1, height);

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Unable to obtain 2D canvas rendering context");
    }

    ctx.drawImage(bmp, 0, 0, width, height);

    let dataUrl = canvas.toDataURL("image/webp", quality);
    if (!dataUrl.startsWith("data:image/webp")) {
      // JPEG has no alpha: paint white behind, or transparency turns black.
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, width, height);
      dataUrl = canvas.toDataURL("image/jpeg", quality);
    }

    return dataUrl;
  } finally {
    if (bmp && typeof bmp.close === "function") {
      bmp.close();
    }
  }
}
