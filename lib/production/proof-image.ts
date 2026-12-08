import "server-only";

import sharp from "sharp";

// The copy of a team composite that a proof shows: smaller than the board's
// picture and with PROOF written across it, in the pixels themselves, so the
// picture a coach or league contact can save is never a usable composite.
//
// The word is drawn as plain lines, not as text: the server that runs this
// has no fonts installed, and text would come out blank there.

export const PROOF_EDGE = 1400;

const LETTERS: Record<string, string> = {
  P: "M0 7 L0 0 L4 0 L4 3.5 L0 3.5",
  R: "M0 7 L0 0 L4 0 L4 3.5 L0 3.5 M2 3.5 L4 7",
  O: "M0 0 L4 0 L4 7 L0 7 Z",
  F: "M0 7 L0 0 L4 0 M0 3.5 L3 3.5",
};

/** The watermark as an SVG the size of the picture: PROOF, tilted, repeated edge to edge. */
export function proofOverlay(width: number, height: number) {
  const unit = Math.max(6, Math.round(Math.min(width, height) / 95)); // one grid square, in pixels
  const word = [..."PROOF"].map((c, i) => `<path transform="translate(${i * 6} 0)" d="${LETTERS[c]}"/>`).join("");
  const tileW = 76 * unit;
  const tileH = 30 * unit;
  const lines = (stroke: string, w: number, opacity: number) =>
    `<g fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" opacity="${opacity}">` +
    `<g transform="translate(${3 * unit} ${3 * unit}) scale(${unit})">${word}</g>` +
    `<g transform="translate(${41 * unit} ${18 * unit}) scale(${unit})">${word}</g></g>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
    `<defs><pattern id="w" width="${tileW}" height="${tileH}" patternUnits="userSpaceOnUse" patternTransform="rotate(-28)">` +
    // A dark line under a light one, so the word shows on light and dark parts alike.
    lines("#000", 1.3, 0.2) +
    lines("#fff", 0.7, 0.45) +
    `</pattern></defs><rect width="100%" height="100%" fill="url(#w)"/></svg>`
  );
}

/** A watermarked JPEG, at most 1,400 pixels on its long side, from a board picture. */
export async function proofCopy(bytes: Uint8Array): Promise<Buffer> {
  const { data, info } = await sharp(bytes).rotate().resize(PROOF_EDGE, PROOF_EDGE, { fit: "inside", withoutEnlargement: true }).toBuffer({ resolveWithObject: true });
  return sharp(data)
    .composite([{ input: Buffer.from(proofOverlay(info.width, info.height)) }])
    .jpeg({ quality: 80, mozjpeg: true })
    .toBuffer();
}
