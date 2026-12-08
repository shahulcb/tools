function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Records a print resolution in a PNG, which canvas exports leave out.
 * Without it, other programs guess the size and print the card at the wrong scale.
 */
export function setPngDpi(png: Uint8Array, dpi: number): Uint8Array {
  const pixelsPerMetre = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // "pHYs"
  view.setUint32(8, pixelsPerMetre);
  view.setUint32(12, pixelsPerMetre);
  chunk[16] = 1; // Unit is metres.
  view.setUint32(17, crc32(chunk.subarray(4, 17)));

  // Goes straight after the 8-byte signature and 25-byte IHDR chunk, before any image data.
  const insertAt = 33;
  const output = new Uint8Array(png.length + chunk.length);
  output.set(png.subarray(0, insertAt));
  output.set(chunk, insertAt);
  output.set(png.subarray(insertAt), insertAt + chunk.length);
  return output;
}

/**
 * Records a print resolution in a JPEG's JFIF header. Canvas exports say 1:1 with no unit,
 * so other programs would otherwise guess the print size. Files without a JFIF header are returned as they are.
 */
export function setJpegDpi(jpeg: Uint8Array, dpi: number): Uint8Array {
  const isJfif =
    jpeg[0] === 0xff && jpeg[1] === 0xd8 && jpeg[2] === 0xff && jpeg[3] === 0xe0 &&
    jpeg[6] === 0x4a && jpeg[7] === 0x46 && jpeg[8] === 0x49 && jpeg[9] === 0x46 && jpeg[10] === 0;
  if (!isJfif) return jpeg;
  const output = jpeg.slice();
  const view = new DataView(output.buffer);
  const density = Math.round(dpi);
  output[13] = 1; // Unit is dots per inch.
  view.setUint16(14, density);
  view.setUint16(16, density);
  return output;
}
