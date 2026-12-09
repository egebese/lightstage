// The geometry a photo is lit by, read from the two maps Nano Banana 3's dense perception draws of it.
//
// surface_normals   camera-space normals as colour, 0.5 = 0. Blue is towards the camera and green is up; which way red
//                   points is not promised, so it is read off the depth map (normalFlips).
// metric_depth      a rainbow from 0 m to infinity: hue 0 (red) is nearest, through yellow, green, cyan and blue to
//                   magenta (hue 300) for the farthest, fading to white for the sky. What is kept of it is the order,
//                   t = hue / 300 in 0..1; how many metres a step of hue is, the model does not say, so the renderer
//                   takes distance as exp(range * t) with a range the user can set (Maps panel).

export interface Geometry {
  normals: HTMLImageElement | null;
  /** t per pixel, top row first; null without a depth map. */
  depth: Float32Array | null;
  dw: number;
  dh: number;
  /** t of what the lights orbit: the near part of the middle of the frame. */
  focus: number;
  flipX: boolean;
  flipY: boolean;
}

const DEPTH_SIDE = 640;

export async function loadImage(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = url;
  await img.decode();
  return img;
}

function pixels(img: HTMLImageElement, w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h).data;
}

/** The rainbow as t in 0..1 (near..far), with banding smoothed inside surfaces and edges left sharp. */
export function decodeDepth(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Float32Array {
  const raw = new Float32Array(w * h);
  for (let i = 0; i < raw.length; i++) {
    const r = rgba[i * 4] / 255, g = rgba[i * 4 + 1] / 255, b = rgba[i * 4 + 2] / 255;
    const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b), sat = mx === 0 ? 0 : d / mx;
    let t = 1;
    if (d > 1e-4) {
      let hue = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      hue = (hue * 60 + 360) % 360;
      t = hue > 330 ? 0 : Math.min(hue / 300, 1);   // past magenta the wheel is red again: the nearest
    }
    // towards white the rainbow says "infinitely far"; pale edge pixels between two hues lean that way too
    const solid = Math.min(Math.max((sat - 0.15) / 0.45, 0), 1);
    raw[i] = 1 + (t - 1) * solid * solid * (3 - 2 * solid);
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = raw[y * w + x];
      let sum = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const v = raw[yy * w + xx];
          if (Math.abs(v - c) < 0.03) { sum += v; n++; }
        }
      }
      out[y * w + x] = sum / n;
    }
  }
  return out;
}

/** t of the nearer quarter of the frame's middle third: the subject, where there is one. */
export function focusOf(depth: Float32Array, w: number, h: number) {
  const vals: number[] = [];
  for (let y = Math.floor(h / 3); y < (2 * h) / 3; y += 2) for (let x = Math.floor(w / 3); x < (2 * w) / 3; x += 2) vals.push(depth[y * w + x]);
  vals.sort((a, b) => a - b);
  return vals[Math.floor(vals.length * 0.25)] ?? 0.3;
}

/**
 * Whether the normal map's red and green point the other way from +x right, +y up. A surface that gets farther to
 * the right faces right; one that gets farther towards the top of the picture faces up (a floor). Both are read over
 * the smooth parts of the picture, where depth changes little from one pixel to the next.
 */
export function normalFlips(normals: Uint8ClampedArray | Uint8Array, depth: Float32Array, w: number, h: number) {
  let cx = 0, cy = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x, gx = depth[i + 1] - depth[i - 1], gy = depth[i - w] - depth[i + w];
      if (Math.abs(gx) > 0.02 || Math.abs(gy) > 0.02) continue;
      cx += (normals[i * 4] / 127.5 - 1) * gx;
      cy += (normals[i * 4 + 1] / 127.5 - 1) * gy;
    }
  }
  return { flipX: cx < 0, flipY: cy < 0 };
}

export async function loadGeometry(normalsUrl: string | null, depthUrl: string | null): Promise<Geometry> {
  const [normals, depthImg] = await Promise.all([normalsUrl ? loadImage(normalsUrl) : null, depthUrl ? loadImage(depthUrl) : null]);
  const g: Geometry = { normals, depth: null, dw: 1, dh: 1, focus: 0.3, flipX: false, flipY: false };
  if (!depthImg) return g;
  const s = Math.min(1, DEPTH_SIDE / Math.max(depthImg.naturalWidth, depthImg.naturalHeight));
  g.dw = Math.max(1, Math.round(depthImg.naturalWidth * s));
  g.dh = Math.max(1, Math.round(depthImg.naturalHeight * s));
  g.depth = decodeDepth(pixels(depthImg, g.dw, g.dh), g.dw, g.dh);
  g.focus = focusOf(g.depth, g.dw, g.dh);
  if (normals) Object.assign(g, normalFlips(pixels(normals, g.dw, g.dh), g.depth, g.dw, g.dh));
  return g;
}
