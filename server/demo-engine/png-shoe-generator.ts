/**
 * Pure TypeScript, Browser + Node Isomorphic PNG Rasterizer & Footwear Renderer.
 * Zero Node built-ins (no fs, zlib, crypto, Buffer). Emits standard RGBA PNG Uint8Array.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let s1 = 1;
  let s2 = 0;
  const mod = 65521;
  for (let i = 0; i < bytes.length; i += 1) {
    s1 = (s1 + bytes[i]) % mod;
    s2 = (s2 + s1) % mod;
  }
  return ((s2 << 16) | s1) >>> 0;
}

function writeU32BE(target: Uint8Array, offset: number, value: number): void {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  writeU32BE(out, 0, data.length);
  for (let i = 0; i < 4; i += 1) {
    out[4 + i] = type.charCodeAt(i);
  }
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  writeU32BE(out, 8 + data.length, crc);
  return out;
}

function wrapZlibStored(raw: Uint8Array): Uint8Array {
  const maxBlock = 65535;
  const blockCount = Math.max(1, Math.ceil(raw.length / maxBlock));
  const out = new Uint8Array(2 + blockCount * 5 + raw.length + 4);
  let pos = 0;
  // CMF=0x78 (deflate 32K window), FLG=0x01 (no dict, FCHECK valid: 0x7801 % 31 === 0)
  out[pos++] = 0x78;
  out[pos++] = 0x01;
  for (let b = 0; b < blockCount; b += 1) {
    const start = b * maxBlock;
    const end = Math.min(raw.length, start + maxBlock);
    const len = end - start;
    const isFinal = b === blockCount - 1 ? 1 : 0;
    out[pos++] = isFinal;
    out[pos++] = len & 0xff;
    out[pos++] = (len >>> 8) & 0xff;
    const nlen = (~len) & 0xffff;
    out[pos++] = nlen & 0xff;
    out[pos++] = (nlen >>> 8) & 0xff;
    if (len > 0) {
      out.set(raw.subarray(start, end), pos);
      pos += len;
    }
  }
  writeU32BE(out, pos, adler32(raw));
  return out;
}

export function encodeRgbaToPng(width: number, height: number, rgba: Uint8Array): Uint8Array {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  const stride = w * 4;
  const raw = new Uint8Array(h * (1 + stride));
  for (let y = 0; y < h; y += 1) {
    const rowOut = y * (1 + stride);
    raw[rowOut] = 0; // filter type 0 (None)
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), rowOut + 1);
  }
  const ihdrData = new Uint8Array(13);
  writeU32BE(ihdrData, 0, w);
  writeU32BE(ihdrData, 4, h);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 6; // color type RGBA
  ihdrData[10] = 0;
  ihdrData[11] = 0;
  ihdrData[12] = 0;

  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = makePngChunk('IHDR', ihdrData);
  const idat = makePngChunk('IDAT', wrapZlibStored(raw));
  const iend = makePngChunk('IEND', new Uint8Array(0));

  const png = new Uint8Array(signature.length + ihdr.length + idat.length + iend.length);
  let offset = 0;
  for (const part of [signature, ihdr, idat, iend]) {
    png.set(part, offset);
    offset += part.length;
  }
  return png;
}

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function uint8ToBase64(bytes: Uint8Array): string {
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < bytes.length;
    const has2 = i + 2 < bytes.length;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    chunks.push(
      BASE64_ALPHABET[(triplet >>> 18) & 0x3f] +
        BASE64_ALPHABET[(triplet >>> 12) & 0x3f] +
        (has1 ? BASE64_ALPHABET[(triplet >>> 6) & 0x3f] : '=') +
        (has2 ? BASE64_ALPHABET[triplet & 0x3f] : '='),
    );
  }
  return chunks.join('');
}

export function pngToDataUrl(png: Uint8Array): string {
  return `data:image/png;base64,${uint8ToBase64(png)}`;
}

// ---------------------------------------------------------------------------
// 5x7 Crisp Bitmap Font for High-Contrast SKU/Metric Labels
// ---------------------------------------------------------------------------

const FONT_5X7: Record<string, string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10011', '10101', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  ':': ['00000', '01100', '01100', '00000', '01100', '01100', '00000'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  '%': ['11001', '11010', '00010', '00100', '01000', '01011', '10011'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

type RgbaTuple = readonly [number, number, number, number];

class Canvas2D {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;

  constructor(width: number, height: number, bg: RgbaTuple) {
    this.width = Math.max(16, Math.floor(width));
    this.height = Math.max(16, Math.floor(height));
    this.data = new Uint8Array(this.width * this.height * 4);
    for (let i = 0; i < this.data.length; i += 4) {
      this.data[i] = bg[0];
      this.data[i + 1] = bg[1];
      this.data[i + 2] = bg[2];
      this.data[i + 3] = bg[3];
    }
  }

  blendPixel(x: number, y: number, color: RgbaTuple, alphaMul = 1): void {
    const px = Math.floor(x);
    const py = Math.floor(y);
    if (px < 0 || py < 0 || px >= this.width || py >= this.height) return;
    const sa = (color[3] / 255) * Math.max(0, Math.min(1, alphaMul));
    if (sa <= 0) return;
    const idx = (py * this.width + px) * 4;
    const da = 1 - sa;
    this.data[idx] = Math.round(color[0] * sa + this.data[idx] * da);
    this.data[idx + 1] = Math.round(color[1] * sa + this.data[idx + 1] * da);
    this.data[idx + 2] = Math.round(color[2] * sa + this.data[idx + 2] * da);
    this.data[idx + 3] = Math.min(255, Math.round(255 * (sa + (this.data[idx + 3] / 255) * da)));
  }

  fillRect(x: number, y: number, w: number, h: number, color: RgbaTuple): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.ceil(x + w));
    const y1 = Math.min(this.height, Math.ceil(y + h));
    for (let py = y0; py < y1; py += 1) {
      for (let px = x0; px < x1; px += 1) {
        this.blendPixel(px, py, color);
      }
    }
  }

  fillRoundedRect(x: number, y: number, w: number, h: number, r: number, color: RgbaTuple): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.ceil(x + w));
    const y1 = Math.min(this.height, Math.ceil(y + h));
    const radius = Math.max(0, Math.min(r, w / 2, h / 2));
    for (let py = y0; py < y1; py += 1) {
      for (let px = x0; px < x1; px += 1) {
        const cx = px + 0.5;
        const cy = py + 0.5;
        const dx = Math.max(x + radius - cx, 0, cx - (x + w - radius));
        const dy = Math.max(y + radius - cy, 0, cy - (y + h - radius));
        const dist = Math.hypot(dx, dy);
        if (dist <= radius + 0.5) {
          const aa = dist <= radius - 0.5 ? 1 : Math.max(0, radius + 0.5 - dist);
          this.blendPixel(px, py, color, aa);
        }
      }
    }
  }

  fillCircle(cx: number, cy: number, radius: number, color: RgbaTuple): void {
    const x0 = Math.max(0, Math.floor(cx - radius - 1));
    const y0 = Math.max(0, Math.floor(cy - radius - 1));
    const x1 = Math.min(this.width, Math.ceil(cx + radius + 1));
    const y1 = Math.min(this.height, Math.ceil(cy + radius + 1));
    for (let py = y0; py < y1; py += 1) {
      for (let px = x0; px < x1; px += 1) {
        const dist = Math.hypot(px + 0.5 - cx, py + 0.5 - cy);
        if (dist <= radius + 0.7) {
          const aa = dist <= radius - 0.5 ? 1 : Math.max(0, radius + 0.7 - dist);
          this.blendPixel(px, py, color, aa);
        }
      }
    }
  }

  fillPolygon(points: ReadonlyArray<readonly [number, number]>, color: RgbaTuple): void {
    if (points.length < 3) return;
    let minY = this.height;
    let maxY = 0;
    for (const [, py] of points) {
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    const yStart = Math.max(0, Math.floor(minY));
    const yEnd = Math.min(this.height - 1, Math.ceil(maxY));
    for (let py = yStart; py <= yEnd; py += 1) {
      const scanY = py + 0.5;
      const intersections: number[] = [];
      for (let i = 0; i < points.length; i += 1) {
        const [x1, y1] = points[i];
        const [x2, y2] = points[(i + 1) % points.length];
        if ((y1 <= scanY && y2 > scanY) || (y2 <= scanY && y1 > scanY)) {
          const t = (scanY - y1) / (y2 - y1);
          intersections.push(x1 + t * (x2 - x1));
        }
      }
      intersections.sort((a, b) => a - b);
      for (let i = 0; i < intersections.length - 1; i += 2) {
        const xFrom = Math.max(0, Math.floor(intersections[i]));
        const xTo = Math.min(this.width - 1, Math.ceil(intersections[i + 1]));
        for (let px = xFrom; px <= xTo; px += 1) {
          this.blendPixel(px, py, color);
        }
      }
    }
  }

  drawSegment(x1: number, y1: number, x2: number, y2: number, thickness: number, color: RgbaTuple): void {
    const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) * 1.5));
    const r = Math.max(0.6, thickness / 2);
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      this.fillCircle(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, r, color);
    }
  }

  drawText(text: string, x: number, y: number, scale: number, color: RgbaTuple): void {
    const clean = text.toUpperCase();
    const s = Math.max(1, Math.round(scale));
    let cursorX = Math.round(x);
    const startY = Math.round(y);
    for (const ch of clean) {
      const glyph = FONT_5X7[ch] ?? FONT_5X7[' '];
      for (let row = 0; row < glyph.length; row += 1) {
        const line = glyph[row];
        for (let col = 0; col < line.length; col += 1) {
          if (line[col] === '1') {
            this.fillRect(cursorX + col * s, startY + row * s, s, s, color);
          }
        }
      }
      cursorX += 6 * s;
    }
  }

  toPng(): Uint8Array {
    return encodeRgbaToPng(this.width, this.height, this.data);
  }
}

function hashText(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

interface ShoeColorTheme {
  upper: RgbaTuple;
  quarter: RgbaTuple;
  midsole: RgbaTuple;
  outsole: RgbaTuple;
  accent: RgbaTuple;
  lace: RgbaTuple;
  backdropTop: readonly [number, number, number];
  backdropBottom: readonly [number, number, number];
}

function resolveColorTheme(styleCode: string, color: string): ShoeColorTheme {
  const c = `${styleCode} ${color}`.toLowerCase();
  const seed = hashText(`${styleCode}|${color}`);
  const accentPool: RgbaTuple[] = [
    [56, 189, 248, 255],
    [249, 115, 22, 255],
    [16, 185, 129, 255],
    [244, 63, 94, 255],
    [139, 92, 246, 255],
  ];
  const fallbackAccent = accentPool[seed % accentPool.length];

  if (c.includes('黑') || c.includes('blk') || c.includes('obsidian')) {
    return {
      upper: [34, 39, 49, 255],
      quarter: [58, 65, 81, 255],
      midsole: [236, 240, 247, 255],
      outsole: [20, 24, 31, 255],
      accent: [56, 189, 248, 255],
      lace: [203, 213, 225, 255],
      backdropTop: [241, 245, 249],
      backdropBottom: [226, 232, 240],
    };
  }
  if (c.includes('米白') || c.includes('白') || c.includes('wht') || c.includes('ivory')) {
    return {
      upper: [245, 242, 234, 255],
      quarter: [219, 213, 200, 255],
      midsole: [255, 253, 248, 255],
      outsole: [168, 146, 118, 255],
      accent: [14, 116, 144, 255],
      lace: [255, 255, 255, 255],
      backdropTop: [248, 250, 252],
      backdropBottom: [232, 236, 242],
    };
  }
  if (c.includes('灰蓝') || c.includes('蓝') || c.includes('nvy') || c.includes('cobalt')) {
    return {
      upper: [37, 74, 128, 255],
      quarter: [71, 112, 168, 255],
      midsole: [242, 247, 252, 255],
      outsole: [26, 46, 78, 255],
      accent: [125, 211, 252, 255],
      lace: [235, 242, 252, 255],
      backdropTop: [239, 246, 255],
      backdropBottom: [219, 234, 254],
    };
  }
  if (c.includes('绿') || c.includes('olive') || c.includes('odg') || c.includes('sage')) {
    return {
      upper: [55, 92, 74, 255],
      quarter: [87, 130, 108, 255],
      midsole: [243, 240, 230, 255],
      outsole: [38, 60, 48, 255],
      accent: [245, 158, 11, 255],
      lace: [230, 234, 224, 255],
      backdropTop: [240, 253, 244],
      backdropBottom: [220, 252, 231],
    };
  }
  if (c.includes('红') || c.includes('crimson') || c.includes('coral') || c.includes('red')) {
    return {
      upper: [185, 42, 55, 255],
      quarter: [219, 77, 89, 255],
      midsole: [250, 248, 246, 255],
      outsole: [42, 26, 30, 255],
      accent: [253, 186, 116, 255],
      lace: [255, 245, 245, 255],
      backdropTop: [255, 241, 242],
      backdropBottom: [254, 226, 226],
    };
  }
  if (c.includes('棕') || c.includes('咖') || c.includes('卡其') || c.includes('sand') || c.includes('brn')) {
    return {
      upper: [145, 102, 68, 255],
      quarter: [176, 134, 98, 255],
      midsole: [244, 236, 224, 255],
      outsole: [84, 56, 36, 255],
      accent: [217, 119, 6, 255],
      lace: [247, 241, 232, 255],
      backdropTop: [254, 252, 232],
      backdropBottom: [245, 235, 214],
    };
  }
  if (c.includes('粉') || c.includes('rose') || c.includes('pnk')) {
    return {
      upper: [219, 112, 147, 255],
      quarter: [238, 154, 180, 255],
      midsole: [255, 251, 252, 255],
      outsole: [131, 56, 86, 255],
      accent: [251, 191, 36, 255],
      lace: [255, 245, 249, 255],
      backdropTop: [253, 242, 248],
      backdropBottom: [252, 231, 243],
    };
  }
  return {
    upper: [88, 101, 119, 255],
    quarter: [120, 134, 154, 255],
    midsole: [246, 248, 251, 255],
    outsole: [44, 52, 64, 255],
    accent: fallbackAccent,
    lace: [241, 245, 249, 255],
    backdropTop: [244, 246, 250],
    backdropBottom: [228, 234, 242],
  };
}

export interface ShoeThumbnailRenderOptions {
  styleCode: string;
  color?: string;
  category?: string;
  width?: number;
  height?: number;
}

/**
 * Render a deterministic, visually distinctive RGBA PNG thumbnail for an AetherStep shoe style+color.
 */
export function renderShoeThumbnailPng(options: ShoeThumbnailRenderOptions): Uint8Array {
  const width = Math.max(64, Math.min(320, Math.round(options.width ?? 128)));
  const height = Math.max(64, Math.min(320, Math.round(options.height ?? width)));
  const styleCode = (options.styleCode || 'AST-101').trim();
  const color = (options.color || '经典黑').trim();
  const category = (options.category || '').trim();
  const theme = resolveColorTheme(styleCode, color);
  const seed = hashText(`${styleCode}:${color}`);
  const archetype = category.includes('拖') || category.includes('凉')
    ? 3
    : category.includes('户外') || category.includes('靴')
      ? 2
      : seed % 3;

  const canvas = new Canvas2D(width, height, [
    theme.backdropTop[0],
    theme.backdropTop[1],
    theme.backdropTop[2],
    255,
  ]);

  // Subtle vertical backdrop gradient & frame border
  for (let y = 0; y < height; y += 1) {
    const t = y / Math.max(1, height - 1);
    const r = Math.round(theme.backdropTop[0] * (1 - t) + theme.backdropBottom[0] * t);
    const g = Math.round(theme.backdropTop[1] * (1 - t) + theme.backdropBottom[1] * t);
    const b = Math.round(theme.backdropTop[2] * (1 - t) + theme.backdropBottom[2] * t);
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      canvas.data[idx] = r;
      canvas.data[idx + 1] = g;
      canvas.data[idx + 2] = b;
      canvas.data[idx + 3] = 255;
    }
  }

  // Soft ground shadow oval
  const sx = width / 128;
  const sy = height / 128;
  canvas.fillRoundedRect(18 * sx, 92 * sy, 92 * sx, 11 * sy, 5 * sy, [15, 23, 42, 38]);

  // Archetype collar height adjustment
  const collarTopY = archetype === 2 ? 32 : archetype === 3 ? 62 : 44;

  // Shoe upper silhouette (pointing right)
  canvas.fillPolygon(
    [
      [20 * sx, 76 * sy],
      [22 * sx, (collarTopY + 12) * sy],
      [33 * sx, collarTopY * sy],
      [50 * sx, (collarTopY + 5) * sy],
      [78 * sx, 58 * sy],
      [104 * sx, 67 * sy],
      [109 * sx, 78 * sy],
      [22 * sx, 81 * sy],
    ],
    theme.upper,
  );

  // Quarter panel contrast overlay
  canvas.fillPolygon(
    [
      [34 * sx, (collarTopY + 10) * sy],
      [62 * sx, (collarTopY + 18) * sy],
      [74 * sx, 76 * sy],
      [30 * sx, 77 * sy],
    ],
    theme.quarter,
  );

  // Accent stripe / speed vector on side panel
  canvas.drawSegment(39 * sx, 68 * sy, 92 * sx, 71 * sy, 4.5 * sx, theme.accent);
  canvas.drawSegment(44 * sx, 62 * sy, 76 * sx, 64 * sy, 2.2 * sx, theme.accent);

  // Midsole wedge
  canvas.fillPolygon(
    [
      [18 * sx, 78 * sy],
      [109 * sx, 77 * sy],
      [110 * sx, 86 * sy],
      [19 * sx, 88 * sy],
    ],
    theme.midsole,
  );

  // Outsole lugs
  canvas.fillRoundedRect(18 * sx, 86 * sy, 92 * sx, 6 * sy, 3 * sy, theme.outsole);

  // Laces (skip for slide archetype)
  if (archetype !== 3) {
    for (let i = 0; i < 3; i += 1) {
      const lx = (56 + i * 7) * sx;
      const ly = (49 + i * 4.5) * sy;
      canvas.drawSegment(lx, ly, lx + 5 * sx, ly + 2.5 * sy, 2 * sx, theme.lace);
    }
  }

  // Top-left style code badge for clear visual verification
  const label = styleCode.slice(0, 8);
  const badgeW = Math.min(width - 12, label.length * 6 + 10);
  canvas.fillRoundedRect(6, 6, badgeW, 13, 3, [15, 23, 42, 210]);
  canvas.drawText(label, 11, 9, 1, [248, 250, 252, 255]);

  // Top-right color swatch dot
  canvas.fillCircle(width - 12, 12, 5, theme.upper);
  canvas.fillCircle(width - 12, 12, 2.4, theme.accent);

  return canvas.toPng();
}

export interface PushSummaryPngInput {
  snapshotDate: string;
  version: string;
  totalInventory: number;
  totalAvailable: number;
  allocatedInTransit: number;
  productionInTransit: number;
  sales30d: number;
  riskSkuCount: number;
  countries: Array<{
    code: string;
    inventory: number;
    sales30d: number;
  }>;
}

/**
 * Render a HUD-style daily inventory summary card PNG (`640x360`) for push preview & testing.
 */
export function renderPushSummaryPreviewPng(input: PushSummaryPngInput): Uint8Array {
  const width = 640;
  const height = 360;
  const canvas = new Canvas2D(width, height, [15, 23, 42, 255]);

  // Header accent strip & brand title
  canvas.fillRect(0, 0, width, 6, [56, 189, 248, 255]);
  canvas.fillRoundedRect(20, 20, width - 40, 52, 8, [30, 41, 59, 255]);
  canvas.drawText('AETHERSTEP // OPSGRID DAILY SUMMARY', 34, 34, 2, [248, 250, 252, 255]);
  canvas.drawText(`DATE ${input.snapshotDate}  VER ${input.version.slice(0, 14)}`, 34, 54, 1, [148, 163, 184, 255]);

  // Four KPI Cards
  const kpis = [
    { label: 'TOTAL INV', value: String(Math.round(input.totalInventory)), accent: [56, 189, 248, 255] as const },
    { label: 'LOCAL STOCK', value: String(Math.round(input.totalAvailable)), accent: [16, 185, 129, 255] as const },
    { label: 'TRANSIT+PROD', value: String(Math.round(input.allocatedInTransit + input.productionInTransit)), accent: [245, 158, 11, 255] as const },
    { label: 'RISK SKUS', value: String(Math.round(input.riskSkuCount)), accent: [244, 63, 94, 255] as const },
  ];

  const cardW = 142;
  kpis.forEach((kpi, idx) => {
    const cx = 20 + idx * (cardW + 10);
    canvas.fillRoundedRect(cx, 88, cardW, 74, 8, [30, 41, 59, 255]);
    canvas.fillRect(cx, 88, cardW, 4, kpi.accent);
    canvas.drawText(kpi.label, cx + 12, 102, 1, [148, 163, 184, 255]);
    canvas.drawText(kpi.value, cx + 12, 124, 2, [248, 250, 252, 255]);
  });

  // Regional Inventory vs 30d Sales bar panel
  canvas.fillRoundedRect(20, 178, width - 40, 162, 8, [30, 41, 59, 255]);
  canvas.drawText('REGIONAL STOCK VS 30D SALES', 34, 192, 1, [148, 163, 184, 255]);
  const maxVal = Math.max(
    1,
    ...input.countries.map((c) => Math.max(c.inventory, c.sales30d)),
  );
  input.countries.slice(0, 5).forEach((country, idx) => {
    const bx = 46 + idx * 114;
    const baseLine = 310;
    const invH = Math.max(8, Math.round((country.inventory / maxVal) * 84));
    const saleH = Math.max(6, Math.round((country.sales30d / maxVal) * 84));
    canvas.fillRoundedRect(bx, baseLine - invH, 28, invH, 4, [56, 189, 248, 255]);
    canvas.fillRoundedRect(bx + 34, baseLine - saleH, 28, saleH, 4, [16, 185, 129, 255]);
    canvas.drawText(country.code, bx + 16, 318, 2, [226, 232, 240, 255]);
  });

  return canvas.toPng();
}

export function renderColorReviewCountrySummaryPng(input: {
  countryCode: string;
  cycle: string;
  anomalyCount: number;
  spuCount: number;
  topStyles: Array<{ spu: string; divergencePct: number }>;
}): Uint8Array {
  const width = 640;
  const height = 280;
  const canvas = new Canvas2D(width, height, [17, 24, 39, 255]);
  canvas.fillRect(0, 0, width, 5, [249, 115, 22, 255]);
  canvas.fillRoundedRect(18, 18, width - 36, 48, 8, [31, 41, 55, 255]);
  canvas.drawText(
    `COLOR RATIO REVIEW // ${input.countryCode} // CYCLE ${input.cycle}`,
    30,
    30,
    2,
    [249, 250, 251, 255],
  );
  canvas.drawText(
    `ANOMALY STYLES: ${input.spuCount}  ITEMS: ${input.anomalyCount}`,
    30,
    50,
    1,
    [253, 186, 116, 255],
  );

  input.topStyles.slice(0, 5).forEach((row, idx) => {
    const ry = 82 + idx * 36;
    canvas.fillRoundedRect(18, ry, width - 36, 28, 6, [31, 41, 55, 255]);
    canvas.drawText(row.spu, 32, ry + 8, 2, [226, 232, 240, 255]);
    const barW = Math.min(300, Math.max(24, Math.abs(Math.round(row.divergencePct * 12))));
    canvas.fillRoundedRect(210, ry + 7, barW, 14, 4, [244, 63, 94, 255]);
    const sign = row.divergencePct >= 0 ? '+' : '-';
    canvas.drawText(`${sign}${Math.abs(row.divergencePct).toFixed(1)}%`, 530, ry + 8, 2, [252, 165, 165, 255]);
  });

  return canvas.toPng();
}
