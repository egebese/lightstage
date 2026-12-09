// A picture taken apart. Two kinds of picture have layers:
//   a photo that Nano Banana 3 decomposed: each layer is a full-canvas PNG, the background with what stood before it
//     painted out and the things cut out on transparency;
//   a graphic it drew as a layered SVG: each layer is one top-level element of that file, and its texts are text.
// Either way a layer is shown or hidden, faded, moved and scaled, and the stack is put together again for the canvas
// (engine/layers.ts).

export interface Layer {
  id: string;
  name: string;
  /** A raster layer's PNG; null for a layer that is an element of the photo's SVG. */
  url: string | null;
  /** Where the layer stood in the stack as the model returned it; for an SVG layer, which of the file's top-level elements it is. */
  node: number;
  visible: boolean;
  opacity: number;
  /** Offset, in shares of the picture's width and height. */
  x: number;
  y: number;
  scale: number;
  /** What the layer is scaled about: the middle of what it shows, in shares of the picture. */
  cx: number;
  cy: number;
}

/** A piece of text of a layered SVG, in the order the file has them. */
export interface SvgText {
  content: string;
  /** A colour set here; null leaves the text as it was drawn. */
  fill: string | null;
  /** The colour it was drawn in, as far as that is a plain colour: what the colour well starts from. */
  drawn: string;
}

let seq = 0;

export function makeLayer(patch: Partial<Layer> & Pick<Layer, "name">): Layer {
  return { id: `y_${Date.now().toString(36)}_${(seq++).toString(36)}`, url: null, node: 0, visible: true, opacity: 1, x: 0, y: 0, scale: 1, cx: 0.5, cy: 0.5, ...patch };
}

export const isMoved = (l: Layer) => l.x !== 0 || l.y !== 0 || l.scale !== 1 || l.opacity !== 1;

/** "layer-geometric-back" as a name: Geometric back. */
export function nameFromId(id: string, fallback: string) {
  const words = id.replace(/^(layer|group|g)[-_]/i, "").replace(/[-_]+/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : fallback;
}

/**
 * How a stack stands, as a string: two that read the same show the same picture. The geometry maps of a photo are
 * read from one such picture and fit no other, so they carry the string of the stack they were read from
 * (store.ts, Maps.layout). A photo in one piece reads "".
 */
export function layoutOf(layers: Layer[] | null, texts: SvgText[] | null): string {
  if (!layers) return "";
  return JSON.stringify([layers.map((l) => [l.node, l.visible, l.opacity, l.x, l.y, l.scale]), texts?.map((t) => [t.content, t.fill]) ?? null]);
}
