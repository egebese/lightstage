// Putting a layered picture together for the canvas, and reading the layers out of what Nano Banana 3 returns.

import { type Layer, type SvgText, makeLayer, nameFromId } from "../lib/layers";
import { loadImage } from "./geometry";

/** What the renderer needs to know of a photo to show it. */
export interface Layered {
  url: string;
  width: number;
  height: number;
  layers: Layer[] | null;
  svg: string | null;
  texts: SvgText[] | null;
}

const images = new Map<string, Promise<HTMLImageElement>>();
function image(url: string) {
  let p = images.get(url);
  if (!p) {
    images.set(url, (p = loadImage(url)));
    p.catch(() => images.delete(url));
  }
  return p;
}

// ---------- raster layers

/** How much of the canvas a layer fills (0..1), and the middle of what it shows. */
export async function footprint(url: string): Promise<{ cover: number; cx: number; cy: number }> {
  const img = await image(url), n = 64, c = document.createElement("canvas");
  c.width = c.height = n;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, n, n);
  const a = ctx.getImageData(0, 0, n, n).data;
  let count = 0, sx = 0, sy = 0;
  for (let i = 0; i < n * n; i++) {
    if (a[i * 4 + 3] <= 128) continue;
    count++;
    sx += (i % n) + 0.5;
    sy += Math.floor(i / n) + 0.5;
  }
  return count ? { cover: count / (n * n), cx: sx / count / n, cy: sy / count / n } : { cover: 0, cx: 0.5, cy: 0.5 };
}

/**
 * The decomposition's PNGs as a stack, bottom first. The model's order is not to be relied on (the background has
 * come last as well as first): the background is the layer that fills the canvas, the others lie on it in the order
 * they came. `names` are the descriptions the decomposition was asked for, background first, where it was.
 */
export async function rasterStack(urls: string[], names: string[]): Promise<Layer[]> {
  const prints = await Promise.all(urls.map(footprint));
  const back = prints.reduce((best, p, i) => (p.cover > prints[best].cover ? i : best), 0);
  const rest = urls.map((_, i) => i).filter((i) => i !== back);
  return [back, ...rest].map((i, at) =>
    makeLayer({ url: urls[i], node: at, name: names[at]?.trim() || (at === 0 ? "Background" : `Layer ${at}`), cx: at === 0 ? 0.5 : prints[i].cx, cy: at === 0 ? 0.5 : prints[i].cy }));
}

const soft = new WeakMap<HTMLImageElement, HTMLCanvasElement | HTMLImageElement>();
/**
 * A cut-out with its edge feathered a little, inward: its alpha times a blurred copy of itself, so it sits on what is
 * behind it instead of being stuck on. What reaches the picture's edge is carried on past it first, and stays whole.
 */
function feathered(img: HTMLImageElement) {
  let out = soft.get(img);
  if (out) return out;
  const w = img.naturalWidth, h = img.naturalHeight, r = Math.max(w, h) / 1200, p = Math.ceil(r * 3);
  const mask = document.createElement("canvas"), cut = document.createElement("canvas"), m = mask.getContext("2d")!, c = cut.getContext("2d")!;
  if (!("filter" in c)) { soft.set(img, img); return img; }
  mask.width = w + 2 * p; mask.height = h + 2 * p;
  for (const [sx, sw, dx, dw] of [[0, 1, 0, p], [0, w, p, w], [w - 1, 1, w + p, p]])
    for (const [sy, sh, dy, dh] of [[0, 1, 0, p], [0, h, p, h], [h - 1, 1, h + p, p]]) m.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
  cut.width = w; cut.height = h;
  c.filter = `blur(${r}px)`;
  c.drawImage(mask, -p, -p);
  c.filter = "none";
  c.globalCompositeOperation = "source-in";
  c.drawImage(img, 0, 0);
  soft.set(img, (out = cut));
  return out;
}

async function composeRaster(layers: Layer[], w: number, h: number) {
  const shown = layers.filter((l) => l.visible && l.opacity > 0 && l.url), imgs = (await Promise.all(shown.map((l) => image(l.url!)))).map(feathered);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  shown.forEach((l, i) => {
    ctx.globalAlpha = l.opacity;
    // scaled about the middle of what it shows, then moved
    ctx.drawImage(imgs[i], (l.x + l.cx * (1 - l.scale)) * w, (l.y + l.cy * (1 - l.scale)) * h, w * l.scale, h * l.scale);
  });
  return c;
}

// ---------- layered SVG

interface Drawing {
  doc: XMLDocument;
  w: number;
  h: number;
}

const NOT_DRAWN: Record<string, true> = { defs: true, style: true, title: true, desc: true, metadata: true, script: true };
const drawn = (root: Element) => [...root.children].filter((e) => !NOT_DRAWN[e.localName]);
const textsOf = (root: Element) => [...root.querySelectorAll("text, tspan")].filter((e) => e.childElementCount === 0 && e.textContent?.trim());
/** The fill a text is drawn in. One kept in <defs> and drawn through a <use> takes the fill the <use> hands down. */
function fillOf(el: Element, root: Element) {
  for (let a: Element | null = el; a && a !== root; a = a.parentElement) {
    if (a.hasAttribute("fill") || (a as SVGElement).style?.fill) break;
    const ref = `#${a.id}`, use = a.id ? [...root.querySelectorAll("use")].find((u) => (u.getAttribute("href") ?? u.getAttribute("xlink:href")) === ref) : null;
    if (use) return getComputedStyle(use).fill;
  }
  return getComputedStyle(el).fill;
}

async function dataUrl(url: string) {
  const blob = await (await fetch(url)).blob(), read = Promise.withResolvers<string>(), reader = new FileReader();
  reader.onload = () => read.resolve(reader.result as string);
  reader.onerror = () => read.reject(reader.error);
  reader.readAsDataURL(blob);
  return read.promise;
}

/**
 * The file's web fonts written into it. An SVG shown as a picture may load nothing from outside itself, so a font
 * it only names by `@import` is not there and its texts fall back to another face. Of each family the Latin ranges
 * are taken, which is what the texts of these graphics are set in.
 */
async function inlineFonts(svg: string): Promise<string> {
  const imports = [...svg.matchAll(/@import\s+url\(\s*['"]?([^'")]+)['"]?\s*\)\s*;?/g)];
  if (!imports.length) return svg;
  const sheets = await Promise.all(imports.map(async ([, href]) => {
    const css = await (await fetch(href.replace(/&amp;/g, "&"))).text();
    const faces = [...css.matchAll(/\/\*\s*([\w-]+)\s*\*\/\s*(@font-face\s*\{[^}]*\})/g)].filter(([, range]) => range === "latin" || range === "latin-ext").map(([, , face]) => face);
    const kept = faces.length ? faces : (css.match(/@font-face\s*\{[^}]*\}/g) ?? []).slice(0, 2);
    return (await Promise.all(kept.map(async (face) => {
      const src = /url\(\s*['"]?([^'")]+)['"]?\s*\)/.exec(face);
      return src ? face.replace(src[1], await dataUrl(src[1])) : face;
    }))).join("\n");
  }).map((p) => p.catch(() => "")));
  let i = 0;
  return svg.replace(/@import\s+url\(\s*['"]?[^'")]+['"]?\s*\)\s*;?/g, () => sheets[i++]);
}

const drawings = new Map<string, Promise<Drawing>>();
function drawing(url: string) {
  let p = drawings.get(url);
  if (!p) {
    p = (async () => {
      const doc = new DOMParser().parseFromString(await inlineFonts(await (await fetch(url)).text()), "image/svg+xml") as XMLDocument, root = doc.documentElement;
      if (root.localName !== "svg") throw new Error("The model's SVG could not be read.");
      const box = root.getAttribute("viewBox")?.trim().split(/[\s,]+/).map(Number);
      const w = box?.[2] || Number.parseFloat(root.getAttribute("width") ?? "") || 1024, h = box?.[3] || Number.parseFloat(root.getAttribute("height") ?? "") || 1024;
      if (!box) root.setAttribute("viewBox", `0 0 ${w} ${h}`);
      return { doc, w, h };
    })();
    drawings.set(url, p);
    p.catch(() => drawings.delete(url));
  }
  return p;
}

const hexOf = (() => {
  let ctx: CanvasRenderingContext2D | null = null;
  return (colour: string | null) => {
    ctx ??= document.createElement("canvas").getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    if (colour) ctx.fillStyle = colour;
    const v = ctx.fillStyle;
    return typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : "#ffffff";
  };
})();

/** The layers and the texts of a layered SVG as it was drawn, and its size. */
export async function readSvg(url: string): Promise<{ layers: Layer[]; texts: SvgText[]; width: number; height: number }> {
  const { doc, w, h } = await drawing(url);
  // laid out off screen once, to find the middle of what each layer shows and the colour each text ends up in
  const host = document.createElement("div"), node = document.importNode(doc.documentElement, true);
  host.style.cssText = `position:fixed;left:-99999px;top:0;width:${w}px;height:${h}px;visibility:hidden;pointer-events:none`;
  node.setAttribute("width", String(w));
  node.setAttribute("height", String(h));
  host.append(node);
  document.body.append(host);
  const frame = node.getBoundingClientRect();
  const layers = drawn(node).map((el, i) => {
    const r = el.getBoundingClientRect(), seen = r.width > 0 && r.height > 0;
    const mid = (v: number) => Math.min(1, Math.max(0, v));
    return makeLayer({
      node: i,
      name: nameFromId(el.id || el.getAttribute("data-name") || "", `${el.localName[0].toUpperCase()}${el.localName.slice(1)} ${i + 1}`),
      cx: seen ? mid((r.left + r.width / 2 - frame.left) / frame.width) : 0.5,
      cy: seen ? mid((r.top + r.height / 2 - frame.top) / frame.height) : 0.5,
    });
  });
  const texts = textsOf(node).map((el) => ({ content: el.textContent ?? "", fill: null, drawn: hexOf(fillOf(el, node)) }));
  host.remove();
  return { layers, texts, width: Math.round(w), height: Math.round(h) };
}

/** The SVG with the layers and texts as they stand now: the file to download, and what is drawn on the canvas. */
export async function editedSvg(url: string, layers: Layer[], texts: SvgText[] | null): Promise<string> {
  const { doc, w, h } = await drawing(url), root = doc.documentElement.cloneNode(true) as Element;
  textsOf(root).forEach((el, i) => {
    const t = texts?.[i];
    if (!t) return;
    if (el.textContent !== t.content) el.textContent = t.content;
    if (t.fill) { el.setAttribute("fill", t.fill); (el as SVGElement).style?.removeProperty("fill"); }
  });
  const nodes = drawn(root);
  for (const l of layers) {
    const el = nodes[l.node];
    if (!el) continue;
    root.append(el);   // in the stack's order, bottom first
    if (!l.visible) { el.setAttribute("display", "none"); continue; }
    if (l.opacity !== 1) el.setAttribute("opacity", String(Number.parseFloat(el.getAttribute("opacity") ?? "1") * l.opacity));
    if (l.x || l.y || l.scale !== 1) {
      const px = l.cx * w, py = l.cy * h;
      el.setAttribute("transform", `translate(${l.x * w + px} ${l.y * h + py}) scale(${l.scale}) translate(${-px} ${-py}) ${el.getAttribute("transform") ?? ""}`.trim());
    }
  }
  // a layer the stack no longer has is not drawn
  nodes.forEach((el, i) => { if (!layers.some((l) => l.node === i)) el.remove(); });
  return new XMLSerializer().serializeToString(root);
}

async function composeSvg(url: string, layers: Layer[], texts: SvgText[] | null, w: number, h: number) {
  const blob = URL.createObjectURL(new Blob([await editedSvg(url, layers, texts)], { type: "image/svg+xml" }));
  try {
    const img = await loadImage(blob), c = document.createElement("canvas");
    c.width = w; c.height = h;
    c.getContext("2d")!.drawImage(img, 0, 0, w, h);
    return c;
  } finally {
    URL.revokeObjectURL(blob);
  }
}

/** The picture as it stands: the photo itself, or its layers put together. */
export function pictureOf(p: Layered): Promise<HTMLImageElement | HTMLCanvasElement> {
  if (!p.layers) return image(p.url);
  return p.svg ? composeSvg(p.svg, p.layers, p.texts, p.width, p.height) : composeRaster(p.layers, p.width, p.height);
}
