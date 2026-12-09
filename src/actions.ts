// What the app does with fal and with files. Each action reads and writes the store; the components only call them.

import { editedSvg, pictureOf, rasterStack, readSvg } from "./engine/layers";
import type { Frame, Histogram, Renderer } from "./engine/renderer";
import * as fal from "./lib/fal";
import { layoutOf } from "./lib/layers";
import { type Preset, presetRig } from "./lib/presets";
import { type LightType, type Rig, MAX_LIGHTS, describeRig, makeLight, neutralRig } from "./lib/rig";
import { type Maps, type Origin, type Photo, emptyMaps, mapsFit, selectedPhoto, useStore } from "./store";

/** The viewport's renderer, while there is one, and who shows the histogram of what it draws. */
export const stage: { renderer: Renderer | null; onHistogram: ((h: Histogram | null) => void) | null } = { renderer: null, onHistogram: null };

// Files picked from disk that fal has not seen yet, by photo id.
const pending = new Map<string, Blob>();

const frameOf = (photo: Photo): Frame => ({ rig: photo.rig, view: "lit", split: 0, range: photo.maps.range });

function requireKey(): string | null {
  const { apiKey, setUi } = useStore.getState();
  if (!apiKey) setUi({ keyDialog: true });
  return apiKey || null;
}

/** Run one fal job with its place in the activity list; a failure becomes a toast and resolves to null. */
async function job<T>(label: string, photoId: string | null, work: (status: fal.OnStatus) => Promise<T>): Promise<T | null> {
  const s = useStore.getState(), id = s.startJob(label, photoId);
  try {
    return await work((line) => useStore.getState().setJobStatus(id, line));
  } catch (e) {
    console.error(e);
    s.toast("error", `${label}: ${fal.errorMessage(e)}`);
    return null;
  } finally {
    useStore.getState().endJob(id);
  }
}

async function pngOf(picture: HTMLImageElement | HTMLCanvasElement, width: number, height: number): Promise<Blob> {
  let canvas = picture;
  if (!(canvas instanceof HTMLCanvasElement)) {
    canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    canvas.getContext("2d")!.drawImage(picture, 0, 0, width, height);
  }
  const encoded = Promise.withResolvers<Blob | null>();
  canvas.toBlob(encoded.resolve, "image/png");
  const blob = await encoded.promise;
  if (!blob) throw new Error("The browser could not encode the picture.");
  return blob;
}

/** The photo where fal can read it. A photo in layers is sent as they stand now, put together. */
async function remoteUrl(key: string, photo: Photo): Promise<string> {
  if (photo.layers) return fal.upload(key, await pngOf(await pictureOf(photo), photo.width, photo.height));
  if (photo.remoteUrl) return photo.remoteUrl;
  const file = pending.get(photo.id);
  if (!file) throw new Error("The file of this photo is gone. Import it again.");
  const url = await fal.upload(key, file);
  pending.delete(photo.id);
  useStore.getState().patchPhoto(photo.id, { remoteUrl: url });
  return url;
}

function addRemote(image: fal.FalImage, size: { width: number; height: number }, more: { name: string; origin: Origin; prompt: string | null; maps?: Maps }) {
  return useStore.getState().addPhoto({
    name: more.name, url: image.url, remoteUrl: image.url, origin: more.origin, prompt: more.prompt,
    width: image.width ?? size.width, height: image.height ?? size.height,
    maps: more.maps ?? emptyMaps(), layers: null, svg: null, texts: null, rig: neutralRig(),
  });
}

/** A picture that is only in this browser so far: it is uploaded when fal first needs it. */
function addLocal(file: Blob, more: { name: string; origin: Origin; width: number; height: number }) {
  const s = useStore.getState();
  const id = s.addPhoto({ ...more, url: URL.createObjectURL(file), remoteUrl: null, prompt: null, maps: emptyMaps(), layers: null, svg: null, texts: null, rig: neutralRig() });
  pending.set(id, file);
  if (s.settings.autoAnalyze && s.apiKey) void analyze(id);
  return id;
}

export async function importFiles(files: File[]) {
  for (const file of files) {
    if (!file.type.startsWith("image/")) continue;
    const bitmap = await createImageBitmap(file).catch(() => null);
    if (!bitmap) { useStore.getState().toast("error", `${file.name} is not an image this browser can read.`); continue; }
    addLocal(file, { name: file.name.replace(/\.[^.]+$/, ""), origin: "upload", width: bitmap.width, height: bitmap.height });
    bitmap.close();
  }
}

/** Have the photo's normals and depth drawn: what the lights need to see its shape. */
export async function analyze(photoId: string) {
  const key = requireKey();
  if (!key) return;
  await job("Reading the scene's geometry", photoId, async (status) => {
    const photo = useStore.getState().photos.find((p) => p.id === photoId);
    if (!photo) return;
    status("Uploading");
    const layout = layoutOf(photo.layers, photo.texts), url = await remoteUrl(key, photo);
    let done = 0;
    const one = async (task: fal.PerceptionTask) => {
      const image = await fal.perceive(key, url, task, "1K", (line) => status(done ? `Normals and depth, 1 of 2 done · ${line}` : line));
      done++;
      return image.url;
    };
    const [normals, depth] = await Promise.all([one("surface_normals"), one("metric_depth")]);
    const now = useStore.getState().photos.find((p) => p.id === photoId);
    if (now) useStore.getState().patchPhoto(photoId, { maps: { ...now.maps, normals, depth, layout } });
  });
}

function afterNew(id: string) {
  const s = useStore.getState();
  if (s.settings.autoAnalyze) void analyze(id);
}

export async function generateImage(prompt: string, withRig: boolean) {
  const key = requireKey(), text = prompt.trim();
  if (!key || !text) return;
  const { settings } = useStore.getState(), rig = selectedPhoto()?.rig;
  const full = withRig && rig && rig.lights.length ? `${text}\n\nLighting:\n${describeRig(rig)}` : text;
  const image = await job("Generating", null, (status) =>
    fal.generate(key, { prompt: full, aspectRatio: settings.aspectRatio, resolution: settings.resolution, thinking: settings.thinking }, status));
  if (image) afterNew(addRemote(image, { width: 1024, height: 1024 }, { name: text.slice(0, 40), origin: "generate", prompt: text }));
}

export async function editImage(instruction: string) {
  const key = requireKey(), text = instruction.trim(), photo = selectedPhoto();
  if (!key || !text || !photo) return;
  const { settings } = useStore.getState();
  const image = await job("Editing", photo.id, async (status) => {
    status("Uploading");
    const url = await remoteUrl(key, photo);
    return fal.edit(key, { prompt: text, imageUrls: [url], resolution: settings.resolution, thinking: settings.thinking }, status);
  });
  if (image) afterNew(addRemote(image, photo, { name: `${photo.name} · edit`, origin: "edit", prompt: text }));
}

// The model is given the photo and the preview: the photo is what must stay, the preview says where the light falls.
const RELIGHT = `Relight the photograph in the first image.

The second image is a rough lighting preview of the same photograph, computed from estimated geometry. Use it only as a guide for where light and shadow fall, for the colour of the light, and for the overall exposure and colour grade. Do not copy its flat shading, banding, halos or other artefacts.

Keep everything else of the first image exactly as it is: identity and faces, pose, composition and framing, every object, materials, textures and fine detail. Add no visible light fixtures, lamps, suns or other new objects: the light is seen only on the surfaces it falls on. Render physically plausible shading, cast shadows, speculars, skin translucency and bounce light, consistent with the three-dimensional shape of the scene. The result is a photograph.

Lighting:
`;

/** The final picture: the model relights the photo with the preview as its guide and the rig in words. */
export async function renderRelight(direction: string) {
  const key = requireKey(), photo = selectedPhoto(), renderer = stage.renderer;
  if (!key || !photo || !renderer) return;
  const { settings } = useStore.getState(), rig = photo.rig, extra = direction.trim();
  const image = await job("Rendering with Nano Banana 3", photo.id, async (status) => {
    status("Uploading the lighting preview");
    const [source, guide] = await Promise.all([remoteUrl(key, photo), renderer.toBlob(frameOf(photo)).then((blob) => fal.upload(key, blob))]);
    const prompt = `${RELIGHT}${describeRig(rig)}${extra ? `\n\nAlso: ${extra}` : ""}`;
    return fal.edit(key, { prompt, imageUrls: [source, guide], resolution: settings.resolution, thinking: settings.thinking }, status);
  });
  // The render has the shape of what it was made from, so the maps of that fit it too: it can be relit again at once.
  if (image) addRemote(image, photo, { name: `${photo.name} · ${rig.look ?? "relit"}`, origin: "render", prompt: extra || null, maps: mapsFit(photo) ? { ...photo.maps, layout: "" } : emptyMaps() });
}

function save(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export async function exportPng() {
  const photo = selectedPhoto(), renderer = stage.renderer;
  if (photo && renderer) save(await renderer.toBlob(frameOf(photo)), `${photo.name || "lightstage"}.png`);
}

// ---------- layers

/** Take the photo apart: Nano Banana 3 cuts its things out and paints the background in behind them. */
export async function splitLayers(count: number, descriptions: string[]) {
  const key = requireKey(), photo = selectedPhoto();
  if (!key || !photo) return;
  const { settings } = useStore.getState();
  const layers = await job("Splitting into layers", photo.id, async (status) => {
    status("Uploading");
    const images = await fal.decompose(key, { imageUrl: await remoteUrl(key, photo), aspectRatio: fal.ratioOf(photo.width, photo.height), count, descriptions, resolution: settings.resolution }, status);
    return rasterStack(images.map((i) => i.url), descriptions.length >= 3 ? descriptions : []);
  });
  if (!layers) return;
  // The model redraws what it cuts out, and the background behind it: put together again the layers are a new
  // picture, near the photo but not it. The maps of the photo do not fit it; its own are read, where that is automatic.
  useStore.getState().patchPhoto(photo.id, { layers, svg: null, texts: null });
  if (settings.autoAnalyze) void analyze(photo.id);
}

/** A graphic drawn as a layered SVG: its elements are the photo's layers and its texts stay text. */
export async function drawVector(prompt: string, withReference: boolean) {
  const key = requireKey(), text = prompt.trim(), open = selectedPhoto();
  if (!key || !text) return;
  const { settings } = useStore.getState();
  const drawn = await job("Drawing a layered SVG", null, async (status) => {
    const imageUrls = withReference && open ? [await remoteUrl(key, open)] : [];
    const result = await fal.drawSvg(key, { prompt: text, aspectRatio: settings.aspectRatio, resolution: settings.resolution, thinking: settings.thinking, imageUrls }, status);
    return { result, read: await readSvg(result.svg.url) };
  });
  if (!drawn) return;
  const { result: { svg, preview_image: preview }, read } = drawn;
  useStore.getState().addPhoto({
    name: text.slice(0, 40), url: preview.url, remoteUrl: preview.url, origin: "svg", prompt: text,
    width: preview.width ?? read.width, height: preview.height ?? read.height,
    maps: emptyMaps(), layers: read.layers, svg: svg.url, texts: read.texts, rig: neutralRig(),
  });
}

/** Back to the photo in one piece. Maps read while it was in layers are maps of another picture: they go. */
export function discardLayers(photo: Photo) {
  const s = useStore.getState();
  s.patchPhoto(photo.id, { layers: null, maps: photo.maps.layout === "" ? photo.maps : emptyMaps() });
  s.setUi({ selectedLayerId: null });
}

/** A layered SVG back to how it was drawn. */
export async function redrawSvg(photo: Photo) {
  if (!photo.svg) return;
  const read = await readSvg(photo.svg);
  useStore.getState().patchPhoto(photo.id, { layers: read.layers, texts: read.texts });
  useStore.getState().setUi({ selectedLayerId: null });
}

/** The layers as they stand, as one new photo: what is lit and rendered from there on has no layers to drift from. */
export async function flattenLayers() {
  const photo = selectedPhoto();
  if (!photo?.layers) return;
  const blob = await pngOf(await pictureOf(photo), photo.width, photo.height);
  addLocal(blob, { name: `${photo.name} · flat`, origin: "edit", width: photo.width, height: photo.height });
}

export async function downloadSvg() {
  const photo = selectedPhoto();
  if (photo?.svg && photo.layers) save(new Blob([await editedSvg(photo.svg, photo.layers, photo.texts)], { type: "image/svg+xml" }), `${photo.name || "lightstage"}.svg`);
}

// ---------- the rig

/**
 * Pick a look. Its lights and ambient are scaled so that the subject of this photo comes out as bright as the look
 * means it to, whichever way it faces the lights: a look is the same look on every photo.
 */
export function applyPreset(p: Preset) {
  const s = useStore.getState(), photo = selectedPhoto();
  if (!photo) return;
  let rig = presetRig(p, photo.rig.grade);
  const gain = stage.renderer?.subjectGain(rig, photo.maps.range) ?? 1;
  if (gain > 1e-3) rig = scaleLight(rig, Math.min(Math.max(p.subject / gain, 0.25), 4));
  s.updateRig(() => rig);
  s.setUi({ selectedLightId: rig.lights[0]?.id ?? null });
  s.commit(p.name);
}

function scaleLight(rig: Rig, k: number): Rig {
  return {
    ...rig,
    ambient: { ...rig.ambient, intensity: Number((rig.ambient.intensity * k).toFixed(3)) },
    lights: rig.lights.map((l) => ({ ...l, intensity: Number((l.intensity * k).toFixed(2)) })),
  };
}

export function addLight(type: LightType) {
  const s = useStore.getState(), photo = selectedPhoto();
  if (!photo || photo.rig.lights.length >= MAX_LIGHTS) return;
  // each new light from another side, so that it is seen at once
  const n = photo.rig.lights.length, light = makeLight(type, { azimuth: [-40, 50, 150, -140][n % 4], elevation: [30, 15, 35, 25][n % 4], name: ["Key", "Fill", "Rim", "Accent"][n % 4] });
  s.updateRig((r) => ({ ...r, lights: [...r.lights, light] }));
  s.setUi({ selectedLightId: light.id });
  s.commit(`Add ${light.name.toLowerCase()} light`);
}

export function removeLight(id: string) {
  const s = useStore.getState();
  s.updateRig((r) => ({ ...r, lights: r.lights.filter((l) => l.id !== id) }));
  if (s.selectedLightId === id) s.setUi({ selectedLightId: null });
  s.commit("Remove light");
}

export function resetRig() {
  const s = useStore.getState();
  s.updateRig(() => neutralRig());
  s.setUi({ selectedLightId: null });
  s.commit("Reset");
}

export function undo(by: 1 | -1) {
  const s = useStore.getState(), h = s.selectedId ? s.history[s.selectedId] : undefined;
  if (h) s.jumpTo(h.index - by);
}
