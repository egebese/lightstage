import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ViewMode } from "./engine/renderer";
import type { Resolution, Thinking } from "./lib/fal";
import { type Layer, type SvgText, layoutOf } from "./lib/layers";
import { type Grade, type Light, type Rig, uid } from "./lib/rig";

export type Origin = "upload" | "generate" | "edit" | "render" | "svg";

/** The geometry a photo is lit by, as the perception model drew it. */
export interface Maps {
  normals: string | null;
  depth: string | null;
  /** How much farther the far end of the depth map is than the near end, as a power of e (Maps panel). */
  range: number;
  /** The stack of layers the maps were read from (lib/layers.ts, layoutOf): they fit no other. "" for a photo in one piece. */
  layout: string;
}

export interface Photo {
  id: string;
  name: string;
  /** What the canvas loads: the remote URL, or an object URL for a file not uploaded yet. */
  url: string;
  remoteUrl: string | null;
  width: number;
  height: number;
  origin: Origin;
  prompt: string | null;
  maps: Maps;
  /** The picture taken apart, bottom layer first; null while it is one piece. With layers the canvas shows them put together. */
  layers: Layer[] | null;
  /** The layered SVG the picture is, for one that Nano Banana 3 drew as vectors: its layers are that file's elements. */
  svg: string | null;
  /** That SVG's pieces of text, as they read now. */
  texts: SvgText[] | null;
  rig: Rig;
}

export interface HistoryStep {
  label: string;
  rig: Rig;
}

export interface Job {
  id: string;
  photoId: string | null;
  label: string;
  status: string;
}

export interface Toast {
  id: string;
  kind: "error" | "info";
  text: string;
}

export interface Settings {
  resolution: Resolution;
  thinking: Thinking;
  aspectRatio: string;
  autoAnalyze: boolean;
}

interface State {
  apiKey: string;
  settings: Settings;
  photos: Photo[];
  selectedId: string | null;
  selectedLightId: string | null;
  /** The layer a drag on the photo moves. */
  selectedLayerId: string | null;
  history: Record<string, { steps: HistoryStep[]; index: number }>;
  view: ViewMode;
  compare: boolean;
  showHandles: boolean;
  keyDialog: boolean;
  jobs: Job[];
  toasts: Toast[];

  setApiKey(key: string): void;
  setSettings(patch: Partial<Settings>): void;
  setUi(patch: Partial<Pick<State, "view" | "compare" | "showHandles" | "keyDialog" | "selectedLightId" | "selectedLayerId">>): void;
  addPhoto(photo: Omit<Photo, "id">, select?: boolean): string;
  patchPhoto(id: string, patch: Partial<Photo>): void;
  updateLayer(photoId: string, layerId: string, patch: Partial<Layer>): void;
  removePhoto(id: string): void;
  select(id: string): void;

  /** Change the selected photo's rig while a control moves; `commit` writes the result into the history. */
  updateRig(fn: (rig: Rig) => Rig): void;
  updateLight(id: string, patch: Partial<Light>): void;
  updateGrade(patch: Partial<Grade>): void;
  commit(label: string): void;
  jumpTo(index: number): void;

  startJob(label: string, photoId: string | null): string;
  setJobStatus(id: string, status: string): void;
  endJob(id: string): void;
  toast(kind: Toast["kind"], text: string): void;
  dismissToast(id: string): void;
}

const HISTORY_LIMIT = 80;
export const emptyMaps = (): Maps => ({ normals: null, depth: null, range: 2.2, layout: "" });

/** Whether the photo has maps of the picture it shows now: moved layers leave the maps behind. */
export const mapsFit = (p: Photo) => !!p.maps.normals && !!p.maps.depth && p.maps.layout === layoutOf(p.layers, p.texts);

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      apiKey: "",
      settings: { resolution: "2K", thinking: "medium", aspectRatio: "3:2", autoAnalyze: true },
      photos: [],
      selectedId: null,
      selectedLightId: null,
      selectedLayerId: null,
      history: {},
      view: "lit",
      compare: false,
      showHandles: true,
      keyDialog: false,
      jobs: [],
      toasts: [],

      setApiKey: (apiKey) => set({ apiKey }),
      setSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
      setUi: (patch) => set(patch),

      addPhoto(photo, select = true) {
        const id = uid("p");
        set((s) => ({
          photos: [...s.photos, { ...photo, id }],
          history: { ...s.history, [id]: { steps: [{ label: "Open", rig: photo.rig }], index: 0 } },
          ...(select ? { selectedId: id, selectedLightId: null, selectedLayerId: null, view: "lit" as const } : {}),
        }));
        return id;
      },
      patchPhoto: (id, patch) => set((s) => ({ photos: s.photos.map((p) => (p.id === id ? { ...p, ...patch } : p)) })),
      updateLayer: (photoId, layerId, patch) =>
        set((s) => ({ photos: s.photos.map((p) => (p.id === photoId && p.layers ? { ...p, layers: p.layers.map((l) => (l.id === layerId ? { ...l, ...patch } : l)) } : p)) })),
      removePhoto(id) {
        set((s) => {
          const at = s.photos.findIndex((p) => p.id === id), photos = s.photos.filter((p) => p.id !== id);
          const { [id]: _gone, ...history } = s.history;
          const selectedId = s.selectedId === id ? (photos[Math.min(at, photos.length - 1)]?.id ?? null) : s.selectedId;
          return { photos, history, selectedId, ...(s.selectedId === id ? { selectedLightId: null, selectedLayerId: null } : {}) };
        });
      },
      select: (id) => set((s) => (s.selectedId === id ? s : { selectedId: id, selectedLightId: null, selectedLayerId: null })),

      updateRig(fn) {
        const id = get().selectedId;
        if (id) set((s) => ({ photos: s.photos.map((p) => (p.id === id ? { ...p, rig: fn(p.rig) } : p)) }));
      },
      updateLight: (id, patch) => get().updateRig((r) => ({ ...r, lights: r.lights.map((l) => (l.id === id ? { ...l, ...patch } : l)) })),
      updateGrade: (patch) => get().updateRig((r) => ({ ...r, grade: { ...r.grade, ...patch } })),
      commit(label) {
        const { selectedId: id, photos, history } = get(), photo = photos.find((p) => p.id === id);
        if (!id || !photo) return;
        const h = history[id] ?? { steps: [], index: -1 };
        if (h.steps[h.index]?.rig === photo.rig) return;
        const steps = [...h.steps.slice(0, h.index + 1), { label, rig: photo.rig }].slice(-HISTORY_LIMIT);
        set({ history: { ...history, [id]: { steps, index: steps.length - 1 } } });
      },
      jumpTo(index) {
        const { selectedId: id, history } = get(), h = id ? history[id] : undefined;
        if (!id || !h || index < 0 || index >= h.steps.length) return;
        const rig = h.steps[index].rig;
        set((s) => ({
          history: { ...history, [id]: { ...h, index } },
          photos: s.photos.map((p) => (p.id === id ? { ...p, rig } : p)),
          selectedLightId: rig.lights.some((l) => l.id === s.selectedLightId) ? s.selectedLightId : null,
        }));
      },

      startJob(label, photoId) {
        const id = uid("j");
        set((s) => ({ jobs: [...s.jobs, { id, photoId, label, status: "Starting" }] }));
        return id;
      },
      setJobStatus: (id, status) => set((s) => ({ jobs: s.jobs.map((j) => (j.id === id ? { ...j, status } : j)) })),
      endJob: (id) => set((s) => ({ jobs: s.jobs.filter((j) => j.id !== id) })),
      toast: (kind, text) => set((s) => ({ toasts: [...s.toasts.slice(-3), { id: uid("t"), kind, text }] })),
      dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
    }),
    {
      name: "lightstage",
      version: 1,
      // A file that was never uploaded has only an object URL, which does not outlive the page: it is not kept.
      partialize: (s) => {
        const photos = s.photos.filter((p) => p.remoteUrl).map((p) => ({ ...p, url: p.remoteUrl! }));
        return { apiKey: s.apiKey, settings: s.settings, photos, selectedId: photos.some((p) => p.id === s.selectedId) ? s.selectedId : (photos[0]?.id ?? null) };
      },
      merge(persisted, current) {
        // photos kept by a version without layers have neither field
        const p = (persisted ?? {}) as Partial<State>, photos = (p.photos ?? []).map((ph) => ({ ...ph, layers: ph.layers ?? null, svg: ph.svg ?? null, texts: ph.texts ?? null, maps: { ...ph.maps, layout: ph.maps.layout ?? "" } }));
        return {
          ...current,
          ...p,
          photos,
          settings: { ...current.settings, ...p.settings },
          history: Object.fromEntries(photos.map((ph) => [ph.id, { steps: [{ label: "Open", rig: ph.rig }], index: 0 }])),
        };
      },
    },
  ),
);

export const useSelected = () => useStore((s) => s.photos.find((p) => p.id === s.selectedId));
export const selectedPhoto = () => {
  const s = useStore.getState();
  return s.photos.find((p) => p.id === s.selectedId);
};
