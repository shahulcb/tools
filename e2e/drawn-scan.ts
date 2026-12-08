import { deflateSync } from "node:zlib";

type Rgb = [number, number, number];

function crc32(buffer: Buffer) {
  let crc = ~0;
  for (const byte of buffer) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return ~crc >>> 0;
}

function chunk(type: string, data: Buffer) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, checksum]);
}

/**
 * A made-up flatbed scan, as a PNG: a dark lid with plain rectangles standing in for cards and a photo.
 * Positions are in pixels. It holds no real details.
 */
export function drawnScan(items: { x: number; y: number; width: number; height: number; colour: Rgb }[], width = 1000, height = 1400, lid: Rgb = [20, 20, 20]) {
  const row = width * 3 + 1;
  const raw = Buffer.alloc(row * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const item = items.find((it) => x >= it.x && x < it.x + it.width && y >= it.y && y < it.y + it.height);
      const colour = item ? item.colour : lid;
      // Stripes inside an item stand in for print, so it isn't one flat colour.
      const stripe = item && Math.floor((y - item.y) / 18) % 3 === 0 && x > item.x + 12 && x < item.x + item.width - 12;
      raw.set(stripe ? [255, 255, 255] : colour, y * row + 1 + x * 3);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** An Aadhaar-sized card, a PAN-sized card and a passport photo, laid out a little apart, as on a counter. */
export function threeItemScan() {
  return drawnScan([
    { x: 80, y: 110, width: 340, height: 215, colour: [200, 190, 150] },
    { x: 530, y: 120, width: 340, height: 215, colour: [60, 120, 200] },
    { x: 230, y: 610, width: 140, height: 180, colour: [180, 140, 120] },
  ]);
}

/**
 * A photograph-like picture that doesn't compress well: smooth colour patches with grain on top, like a real scan. It is
 * made the same way every time, so a test can count on its size.
 */
export function grainyPicture(width = 1400, height = 1000): Buffer {
  const row = width * 3 + 1;
  const raw = Buffer.alloc(row * height);
  let seed = 12345;
  const next = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const base = [120 + 90 * Math.sin(x / 110), 130 + 80 * Math.sin(y / 90 + x / 300), 140 + 70 * Math.cos((x + y) / 170)];
      for (let c = 0; c < 3; c++) raw[y * row + 1 + x * 3 + c] = Math.max(0, Math.min(255, Math.round(base[c] + (next() - 0.5) * 70)));
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
