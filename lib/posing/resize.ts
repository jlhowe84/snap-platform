import { POSING_MAX_EDGE } from "./types";

/**
 * Shrinks a picture in the browser before it is uploaded, so a camera
 * original of many megabytes becomes a file a phone opens at once. A picture
 * already small enough, or one the browser cannot read, goes up as it is.
 */
export async function shrinkPicture(file: File): Promise<{ blob: Blob; mime: string }> {
  const original = { blob: file as Blob, mime: file.type };
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, POSING_MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size <= 1024 * 1024) {
      bitmap.close();
      return original;
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
    return blob && blob.size > 0 ? { blob, mime: "image/jpeg" } : original;
  } catch {
    return original;
  }
}
