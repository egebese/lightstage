import { Columns2, Crosshair, ImagePlus, KeyRound, LoaderCircle, Sparkles } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { stage } from "../actions";
import { loadGeometry } from "../engine/geometry";
import { pictureOf } from "../engine/layers";
import { type Frame, Renderer, type ViewMode } from "../engine/renderer";
import { latest } from "../lib/latest";
import { discToLight, isBehind, lightToDisc } from "../lib/rig";
import { type Photo, mapsFit, useStore } from "../store";
import { IconButton, Segmented } from "./ui";

const VIEWS: { value: ViewMode; label: string; title: string }[] = [
  { value: "lit", label: "Lit", title: "The photo under the rig" },
  { value: "lighting", label: "Light", title: "The light alone, on grey" },
  { value: "normals", label: "Normals", title: "The normal map the lights see" },
  { value: "depth", label: "Depth", title: "The depth map: white is near" },
  { value: "original", label: "Original", title: "The photo as it is  ( \\ )" },
];
const PAD = 28, MAX_ZOOM = 8;

interface Box { x: number; y: number; w: number; h: number }

export function Viewport({ photo, onImport, onGenerate }: { photo: Photo | undefined; onImport(): void; onGenerate(): void }) {
  const view = useStore((s) => s.view), compare = useStore((s) => s.compare), showHandles = useStore((s) => s.showHandles), setUi = useStore((s) => s.setUi);
  const apiKey = useStore((s) => s.apiKey);
  const jobs = useStore(useShallow((s) => s.jobs.filter((j) => j.photoId === (photo?.id ?? null) || j.photoId === null)));
  const wrap = useRef<HTMLDivElement>(null), canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState<number | null>(null);   // null: fit
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [split, setSplit] = useState(0.5);
  const [shown, setShown] = useState<string | null>(null);   // the id of the photo on the GPU
  const [drawn, setDrawn] = useState(0);                      // counts pictures and maps put on the GPU, to redraw
  const selectedLayer = useStore((s) => photo?.layers?.find((l) => l.id === s.selectedLayerId));
  const [failed, setFailed] = useState<string | null>(null);

  useLayoutEffect(() => {
    const el = wrap.current!, ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    try {
      stage.renderer = new Renderer(canvasRef.current!);
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e));
    }
    return () => { stage.renderer = null; };
  }, []);

  // The photo, then its maps. A photo in layers is put together again whenever a layer changes; while one picture is
  // being made the newest state waits and the ones between are skipped (lib/latest.ts).
  // (maps read before a layer was moved are maps of another picture: with them the lights would fall on what is no longer there)
  const id = photo?.id, fits = !!photo && mapsFit(photo), normals = fits ? photo.maps.normals : null, depth = fits ? photo.maps.depth : null;
  const onGpu = useRef<string | null>(null);
  const [show] = useState(() => latest<Photo>(async (p, waiting) => {
    const picture = await pictureOf(p), r = stage.renderer, next = waiting();
    // while it was being made another photo may have been opened: that one is made next, this one dropped
    if (!r || (next && next.id !== p.id)) return;
    r.setSource(picture);
    if (onGpu.current !== p.id) r.setGeometry(null);
    onGpu.current = p.id;
    setShown(p.id);
    setDrawn((n) => n + 1);
  }, (e) => {
    console.error(e);
    useStore.getState().toast("error", "The photo could not be shown. Its fal URL may have expired.");
  }));
  useEffect(() => { setZoom(null); setPan({ x: 0, y: 0 }); }, [id]);
  useEffect(() => { if (photo) show(photo); }, [id, photo?.url, photo?.layers, photo?.texts, photo?.svg]);
  useEffect(() => {
    const r = stage.renderer;
    if (!r || !id || shown !== id) return;
    let live = true;
    loadGeometry(normals, depth).then((g) => {
      if (!live || onGpu.current !== id) return;
      r.setGeometry(g);
      setDrawn((n) => n + 1);
    }, () => live && useStore.getState().toast("error", "The geometry maps could not be loaded. Read the geometry again."));
    return () => { live = false; };
  }, [shown, id, normals, depth]);


  // where the picture sits in the viewport
  const ready = !!photo && shown === photo.id && size.w > 0;
  const fit = photo ? Math.min((size.w - PAD * 2) / photo.width, (size.h - PAD * 2) / photo.height) : 1;
  const scale = zoom ?? fit;
  const box: Box = photo
    ? { w: photo.width * scale, h: photo.height * scale, x: (size.w - photo.width * scale) / 2 + pan.x, y: (size.h - photo.height * scale) / 2 + pan.y }
    : { x: 0, y: 0, w: 0, h: 0 };

  const rig = photo?.rig, range = photo?.maps.range ?? 2.2;
  useEffect(() => {
    const r = stage.renderer;
    if (!r || !ready || !rig) return;
    const frame: Frame = { rig, view, split: compare && view !== "original" ? split : 0, range };
    const dpr = Math.min(window.devicePixelRatio || 1, 2), k = Math.min(1, r.srcW / (box.w * dpr), r.srcH / (box.h * dpr));
    const raf = requestAnimationFrame(() => {
      r.resize(Math.max(1, Math.round(box.w * dpr * k)), Math.max(1, Math.round(box.h * dpr * k)));
      r.render(frame);
    });
    const later = setTimeout(() => stage.onHistogram?.(r.histogram(frame)), 140);
    return () => { cancelAnimationFrame(raf); clearTimeout(later); };
  }, [ready, rig, view, compare, split, range, box.w, box.h, drawn]);
  useEffect(() => { if (!photo) stage.onHistogram?.(null); }, [photo]);

  // zoom about the pointer; a plain wheel pans
  const zoomAt = useCallback((next: number | null, cx: number, cy: number) => {
    if (!photo) return;
    const to = next === null ? fit : Math.min(MAX_ZOOM, Math.max(fit * 0.5, next));
    if (next === null || Math.abs(to - fit) < 1e-4) { setZoom(null); setPan({ x: 0, y: 0 }); return; }
    // the point of the photo under the pointer stays under it
    const px = (cx - box.x) / scale, py = (cy - box.y) / scale;
    setZoom(to);
    setPan({ x: cx - px * to - (size.w - photo.width * to) / 2, y: cy - py * to - (size.h - photo.height * to) / 2 });
  }, [photo, fit, scale, box.x, box.y, size.w, size.h]);
  useEffect(() => {
    const el = wrap.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) zoomAt(scale * Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
      else if (zoom !== null) setPan((p) => ({ x: p.x - e.deltaX, y: p.y - e.deltaY }));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [zoomAt, scale, zoom]);

  // a drag on the photo moves the selected layer; with none selected it pans a zoomed picture
  const drag = useRef<{ x: number; y: number; pan: { x: number; y: number }; layer: { id: string; x: number; y: number } | null } | null>(null);
  const local = (e: { clientX: number; clientY: number }) => { const r = wrap.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

  return (
    <main className="viewport">
      <div
        ref={wrap}
        className="stage"
        data-pannable={zoom !== null && !selectedLayer}
        data-moving={!!selectedLayer}
        onPointerDown={(e) => {
          if ((zoom === null && !selectedLayer) || e.button !== 0 || (e.target as Element).closest("[data-handle], .split")) return;
          drag.current = { x: e.clientX, y: e.clientY, pan, layer: selectedLayer ? { id: selectedLayer.id, x: selectedLayer.x, y: selectedLayer.y } : null };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          if (d.layer && photo) useStore.getState().updateLayer(photo.id, d.layer.id, { x: d.layer.x + (e.clientX - d.x) / box.w, y: d.layer.y + (e.clientY - d.y) / box.h });
          else setPan({ x: d.pan.x + e.clientX - d.x, y: d.pan.y + e.clientY - d.y });
        }}
        onPointerUp={() => { drag.current = null; }}
        onDoubleClick={(e) => { if (!(e.target as Element).closest("[data-handle], .split")) { const p = local(e); zoomAt(zoom === null ? 1 : null, p.x, p.y); } }}
      >
        <canvas ref={canvasRef} className="photo" style={{ left: box.x, top: box.y, width: box.w, height: box.h, visibility: ready ? "visible" : "hidden" }} />
        {ready && photo && compare && view !== "original" && <Split box={box} value={split} onChange={setSplit} />}
        {ready && photo && showHandles && (view === "lit" || view === "lighting") && <Handles photo={photo} box={box} />}
        {photo && !ready && !failed && <div className="stage-note"><LoaderCircle size={18} className="spin" /></div>}
        {ready && selectedLayer && <div className="stage-hint">Drag to move “{selectedLayer.name}” · Esc when done</div>}
        {failed && <div className="stage-note">{failed}</div>}
        {!photo && !failed && (
          <div className="welcome">
            <h1>Light a photograph</h1>
            <p>Generate a picture or bring your own, place lights around it, then let Nano Banana 3 render the final relight. It runs in this browser on your own fal key.</p>
            <div className="row center">
              {!apiKey && <button className="button primary" onClick={() => setUi({ keyDialog: true })}><KeyRound size={14} strokeWidth={2} />Add fal key</button>}
              <button className={apiKey ? "button primary" : "button"} onClick={onImport}><ImagePlus size={14} strokeWidth={2} />Open a photo</button>
              <button className="button" onClick={onGenerate}><Sparkles size={14} strokeWidth={2} />Generate one</button>
            </div>
            <p className="faint">or drop image files anywhere</p>
          </div>
        )}
        {jobs.length > 0 && (
          <ul className="jobs" aria-live="polite">
            {jobs.map((j) => <li key={j.id}><LoaderCircle size={13} className="spin" /><b>{j.label}</b><span>{j.status}</span></li>)}
          </ul>
        )}
      </div>
      <div className="toolbar">
        <Segmented label="View" value={view} options={VIEWS} onChange={(v) => setUi({ view: v })} />
        <span className="toolbar-gap" />
        <IconButton label="Before and after, side by side" active={compare} onClick={() => setUi({ compare: !compare })}><Columns2 size={15} strokeWidth={1.5} /></IconButton>
        <IconButton label="Light handles on the photo" active={showHandles} onClick={() => setUi({ showHandles: !showHandles })}><Crosshair size={15} strokeWidth={1.5} /></IconButton>
        <span className="toolbar-gap" />
        <button className="toolbar-zoom" aria-pressed={zoom === null} onClick={() => zoomAt(null, size.w / 2, size.h / 2)}>Fit</button>
        <button className="toolbar-zoom" aria-pressed={zoom === 1} onClick={() => zoomAt(1, size.w / 2, size.h / 2)}>100%</button>
        <span className="toolbar-readout">{photo ? `${Math.round(scale * 100)}%` : ""}</span>
        {photo && <span className="toolbar-readout wide">{photo.width} × {photo.height}</span>}
      </div>
    </main>
  );
}

function Split({ box, value, onChange }: { box: Box; value: number; onChange(v: number): void }) {
  const move = (e: React.PointerEvent) => { if (e.buttons & 1) onChange(Math.min(1, Math.max(0, (e.clientX - e.currentTarget.parentElement!.getBoundingClientRect().left - box.x) / box.w))); };
  return (
    <div className="split" style={{ left: box.x + box.w * value, top: box.y, height: box.h }} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={move}>
      <span className="split-tag before">Before</span>
      <span className="split-tag after">After</span>
      <span className="split-grip" />
    </div>
  );
}

/** The lights on the photo itself: the same sphere as the panel's, laid over the picture. */
function Handles({ photo, box }: { photo: Photo; box: Box }) {
  const selectedId = useStore((s) => s.selectedLightId);
  const { setUi, updateLight, commit } = useStore.getState();
  const dragging = useRef<string | null>(null);
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2, R = Math.min(box.w, box.h) * 0.44;
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const light = photo.rig.lights.find((l) => l.id === dragging.current);
    if (!light) return;
    const r = e.currentTarget.getBoundingClientRect();
    updateLight(light.id, discToLight((e.clientX - r.left - cx) / R, (e.clientY - r.top - cy) / R, isBehind(light.azimuth)));
  };
  return (
    <svg
      className="handles"
      onPointerMove={(e) => { if (dragging.current) move(e); }}
      onPointerUp={() => { if (dragging.current) commit("Move light"); dragging.current = null; }}
    >
      {dragging.current && <circle cx={cx} cy={cy} r={R} className="handles-sphere" />}
      {photo.rig.lights.map((l) => {
        const p = lightToDisc(l.azimuth, l.elevation), x = cx + p.x * R, y = cy + p.y * R, behind = isBehind(l.azimuth), on = l.id === selectedId;
        return (
          <g key={l.id} data-handle data-selected={on} data-off={!l.enabled}
            onPointerDown={(e) => { e.stopPropagation(); dragging.current = l.id; e.currentTarget.ownerSVGElement!.setPointerCapture(e.pointerId); setUi({ selectedLightId: l.id }); }}
          >
            {on && <line x1={cx} y1={cy} x2={x} y2={y} className="handles-ray" />}
            <circle cx={x} cy={y} r={16} className="handles-hit" />
            <circle cx={x} cy={y} r={on ? 9 : 7} className="handles-halo" />
            <circle cx={x} cy={y} r={on ? 7 : 5.5} fill={behind ? "rgba(0,0,0,0.35)" : l.color} stroke={behind ? l.color : "none"} strokeWidth={2} strokeDasharray={behind ? "3 2" : undefined} />
            <text x={x} y={y - 14} className="handles-label">{l.name}</text>
          </g>
        );
      })}
    </svg>
  );
}
