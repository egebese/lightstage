// fal, called straight from the browser with the user's own key. Nothing here knows about the app's state.

import { ApiError, createFalClient, type FalClient, type QueueStatus } from "@fal-ai/client";

export const ENDPOINTS = {
  generate: "google/nano-banana-3",
  edit: "google/nano-banana-3/edit",
  perceive: "google/nano-banana-3/dense-perception",
  decompose: "google/nano-banana-3/layer-decomposition",
  svg: "google/nano-banana-3/svg-layering",
} as const;

export type Resolution = "1K" | "2K" | "4K";
export type Thinking = "minimal" | "medium" | "high";
export type PerceptionTask = "surface_normals" | "metric_depth";

export interface FalImage {
  url: string;
  width: number | null;
  height: number | null;
}

export type OnStatus = (line: string) => void;

let cached: { key: string; client: FalClient } | null = null;
function clientFor(key: string) {
  if (cached?.key !== key) cached = { key, client: createFalClient({ credentials: key, suppressLocalCredentialsWarning: true }) };
  return cached.client;
}

async function run<T>(key: string, endpoint: string, input: Record<string, unknown>, onStatus?: OnStatus): Promise<T> {
  let seen = 0;
  const { data } = await clientFor(key).subscribe(endpoint, {
    input,
    logs: true,
    onQueueUpdate(status: QueueStatus) {
      if (!onStatus) return;
      if (status.status === "IN_QUEUE") onStatus(status.queue_position ? `Queued, position ${status.queue_position}` : "Queued");
      else if (status.status === "IN_PROGRESS") {
        const logs = status.logs ?? [];
        onStatus(logs.length > seen ? logs[logs.length - 1].message : "Running");
        seen = logs.length;
      }
    },
  });
  return data as T;
}

export function generate(key: string, o: { prompt: string; aspectRatio: string; resolution: Resolution; thinking: Thinking }, onStatus?: OnStatus) {
  return run<{ images: FalImage[] }>(key, ENDPOINTS.generate, {
    prompt: o.prompt, aspect_ratio: o.aspectRatio, resolution: o.resolution, thinking_level: o.thinking, output_format: "png", num_images: 1,
  }, onStatus).then((r) => first(r.images));
}

export function edit(key: string, o: { prompt: string; imageUrls: string[]; resolution: Resolution; thinking: Thinking }, onStatus?: OnStatus) {
  return run<{ images: FalImage[] }>(key, ENDPOINTS.edit, {
    prompt: o.prompt, image_urls: o.imageUrls, resolution: o.resolution, thinking_level: o.thinking, output_format: "png", num_images: 1,
  }, onStatus).then((r) => first(r.images));
}

// The maps as the model draws them unasked: which way its normals point is read off the depth map afterwards
// (engine/geometry.ts), so no convention is asked for here.
export function perceive(key: string, imageUrl: string, task: PerceptionTask, resolution: Resolution, onStatus?: OnStatus) {
  return run<{ image: FalImage }>(key, ENDPOINTS.perceive, { image_url: imageUrl, task, resolution }, onStatus).then((r) => r.image);
}

const RATIOS = ["1:1", "5:4", "4:5", "4:3", "3:4", "3:2", "2:3", "16:9", "9:16", "21:9", "4:1", "1:4", "8:1", "1:8"];

/** The aspect ratio the models know that is nearest a picture's. */
export function ratioOf(width: number, height: number) {
  const off = (r: string) => { const [a, b] = r.split(":").map(Number); return Math.abs(Math.log(a / b / (width / height))); };
  return RATIOS.reduce((best, r) => (off(r) < off(best) ? r : best));
}

/**
 * The picture as full-canvas PNG layers that lie on one another: a background with what stood before it painted out,
 * and the things cut out on transparency. The photo's own aspect ratio is asked for: left to itself the model lets
 * the things drift from where they stand.
 */
export function decompose(key: string, o: { imageUrl: string; aspectRatio: string; count: number; descriptions: string[]; resolution: Resolution }, onStatus?: OnStatus) {
  const named = o.descriptions.length >= 3 ? { layers: o.descriptions.slice(0, 6) } : { num_layers: o.count };
  return run<{ layers: FalImage[] }>(key, ENDPOINTS.decompose, { image_url: o.imageUrl, aspect_ratio: o.aspectRatio, resolution: o.resolution, ...named }, onStatus).then((r) => {
    if (!r.layers?.length) throw new Error("The model returned no layers.");
    return r.layers;
  });
}

export interface LayeredSvg {
  svg: { url: string };
  preview_image: FalImage;
}

/** A graphic drawn as vectors, each element of it a layer of its own, with the picture of it as pixels. */
export function drawSvg(key: string, o: { prompt: string; aspectRatio: string; resolution: Resolution; thinking: Thinking; imageUrls: string[] }, onStatus?: OnStatus) {
  return run<LayeredSvg>(key, ENDPOINTS.svg, {
    prompt: o.prompt, aspect_ratio: o.aspectRatio, resolution: o.resolution, thinking_level: o.thinking, ...(o.imageUrls.length ? { image_urls: o.imageUrls } : {}),
  }, onStatus);
}

export function upload(key: string, file: Blob) {
  return clientFor(key).storage.upload(file);
}

function first(images: FalImage[] | undefined) {
  if (!images?.length) throw new Error("The model returned no image.");
  return images[0];
}

/** What went wrong, as one line a person can act on. */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 401) return "fal rejected the API key. Check it in the key dialog.";
    if (e.status === 403) return "This key is not allowed to run the model (403). Check the key's scope and the account's balance.";
    const detail = (e.body as { detail?: unknown } | undefined)?.detail;
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail) && detail.length) {
      const d = detail[0] as { msg?: string; loc?: unknown[] };
      return [Array.isArray(d.loc) ? d.loc.slice(1).join(".") : "", d.msg ?? ""].filter(Boolean).join(": ") || e.message;
    }
    return e.message || `fal returned ${e.status}`;
  }
  return e instanceof Error ? e.message : String(e);
}
