import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDir, "..");
const [sourceArg, outputArg, fit = "contain"] = process.argv.slice(2);
const sourcePath = sourceArg
  ? path.resolve(projectRoot, sourceArg)
  : path.join(projectRoot, "src-tauri", "icons", "icon.png");
const outputPath = outputArg
  ? path.resolve(projectRoot, outputArg)
  : path.join(projectRoot, "src-tauri", "icons", "icon.ico");
const sizes = [16, 24, 32, 48, 64, 128, 256];

if (fit !== "contain" && fit !== "cover") {
  throw new Error(`Unsupported icon resize mode: ${fit}`);
}

const images = await Promise.all(
  sizes.map((size) =>
    sharp(sourcePath)
      .resize(size, size, {
        fit,
        position: "attention",
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .ensureAlpha()
      .raw()
      .toBuffer(),
  ),
);

const headerSize = 6 + sizes.length * 16;
const dibImages = images.map((rgba, index) => {
  const size = sizes[index];
  const xorBitmap = Buffer.alloc(size * size * 4);
  const andMaskRowBytes = Math.ceil(size / 32) * 4;
  const andMask = Buffer.alloc(andMaskRowBytes * size);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const sourceOffset = (y * size + x) * 4;
      const targetOffset = ((size - y - 1) * size + x) * 4;
      xorBitmap[targetOffset] = rgba[sourceOffset + 2];
      xorBitmap[targetOffset + 1] = rgba[sourceOffset + 1];
      xorBitmap[targetOffset + 2] = rgba[sourceOffset];
      xorBitmap[targetOffset + 3] = rgba[sourceOffset + 3];
      if (rgba[sourceOffset + 3] < 128) {
        const maskRow = size - y - 1;
        const maskOffset = maskRow * andMaskRowBytes + Math.floor(x / 8);
        andMask[maskOffset] |= 0x80 >> (x % 8);
      }
    }
  }

  const dibHeader = Buffer.alloc(40);
  dibHeader.writeUInt32LE(40, 0);
  dibHeader.writeInt32LE(size, 4);
  dibHeader.writeInt32LE(size * 2, 8);
  dibHeader.writeUInt16LE(1, 12);
  dibHeader.writeUInt16LE(32, 14);
  dibHeader.writeUInt32LE(0, 16);
  dibHeader.writeUInt32LE(xorBitmap.length, 20);

  return Buffer.concat([dibHeader, xorBitmap, andMask]);
});
const icon = Buffer.alloc(
  headerSize + dibImages.reduce((total, image) => total + image.length, 0),
);
icon.writeUInt16LE(0, 0);
icon.writeUInt16LE(1, 2);
icon.writeUInt16LE(dibImages.length, 4);

let imageOffset = headerSize;
dibImages.forEach((image, index) => {
  const entryOffset = 6 + index * 16;
  const size = sizes[index];
  icon[entryOffset] = size === 256 ? 0 : size;
  icon[entryOffset + 1] = size === 256 ? 0 : size;
  icon[entryOffset + 2] = 0;
  icon[entryOffset + 3] = 0;
  icon.writeUInt16LE(1, entryOffset + 4);
  icon.writeUInt16LE(32, entryOffset + 6);
  icon.writeUInt32LE(image.length, entryOffset + 8);
  icon.writeUInt32LE(imageOffset, entryOffset + 12);
  image.copy(icon, imageOffset);
  imageOffset += image.length;
});

await fs.writeFile(outputPath, icon);
console.log(
  `Generated ${path.relative(projectRoot, outputPath)} (${sizes.join(", ")} px).`,
);
