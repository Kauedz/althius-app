import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { ALTHIUS_MARK, webDarkTokens } from "../src/index.ts";

const publicDir = fileURLToPath(new URL("../../../apps/web/public/", import.meta.url));
const GRID = 1024;

type Plate = { dot: boolean; rounded: boolean };

// The symbol in bone over graphite, with the primary-colored dot. Favicons at 32px and below drop
// the dot (manual v2.0) and draw the symbol larger so it still reads.
function plate({ dot, rounded }: Plate, size: number) {
  const { symbol, symbolWidth, width, height } = ALTHIUS_MARK;
  const { cx, cy, r } = ALTHIUS_MARK.dot;
  const scale = ((dot ? 0.5 : 0.62) * GRID) / height;
  const x = (GRID - (dot ? width : symbolWidth) * scale) / 2;
  const y = (GRID - height * scale) / 2;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${GRID} ${GRID}">` +
      `<rect width="${GRID}" height="${GRID}" rx="${rounded ? 200 : 0}" fill="${webDarkTokens.background}"/>` +
      `<g transform="translate(${x} ${y}) scale(${scale})">` +
      `<path d="${symbol}" fill="${webDarkTokens.foreground}"/>` +
      (dot ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${webDarkTokens.primary}"/>` : "") +
      "</g></svg>",
  );
}

const render = (variant: Plate, size: number) => sharp(plate(variant, size)).png().toBuffer();

async function png(name: string, variant: Plate, size: number) {
  await writeFile(`${publicDir}${name}`, await render(variant, size));
}

// PNG frames in ICO are supported by modern Windows and browser favicon loaders.
async function ico(name: string, frames: { variant: Plate; size: number }[]) {
  const images = await Promise.all(frames.map(({ variant, size }) => render(variant, size)));
  const header = Buffer.alloc(6 + images.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach((image, index) => {
    const entry = 6 + index * 16;
    header[entry] = header[entry + 1] = frames[index]?.size ?? 0;
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(image.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += image.length;
  });
  await writeFile(`${publicDir}${name}`, Buffer.concat([header, ...images]));
}

const small = { dot: false, rounded: true };
const rounded = { dot: true, rounded: true };
const square = { dot: true, rounded: false };

await png("favicon-16x16.png", small, 16);
await png("favicon-32x32.png", small, 32);
await png("favicon.png", rounded, 128);
await png("apple-touch-icon.png", square, 180);
await png("icon-192.png", square, 192);
await png("icon-512.png", square, 512);
await ico("favicon.ico", [
  { variant: small, size: 16 },
  { variant: small, size: 32 },
  { variant: rounded, size: 48 },
]);
