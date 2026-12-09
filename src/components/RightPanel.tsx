import { RotateCcw, WandSparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { analyze, renderRelight, resetRig, stage } from "../actions";
import type { Histogram as Bins } from "../engine/renderer";
import { type Grade, type Rig, type WheelName, WHEELS, wheelHue } from "../lib/rig";
import { type Photo, useStore } from "../store";
import { LayersPanel } from "./Layers";
import { LightRig } from "./LightRig";
import { ColourWell, Panel, Slider } from "./ui";

const signed = (v: number) => `${v > 0 ? "+" : ""}${Math.round(v)}`;
const stops = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(2)}`;
const pct = (v: number) => String(Math.round(v * 100));

const TEMP_TRACK = "linear-gradient(90deg, #3f7fe0, #8a8a8a 50%, #e8b93a)";
const TINT_TRACK = "linear-gradient(90deg, #4fb85a, #8a8a8a 50%, #c657c4)";

export function RightPanel({ photo }: { photo: Photo | undefined }) {
  return (
    <aside className="side side-right">
      <HistogramView />
      {photo ? (
        <>
          <div className="side-scroll">
            <LightRig photo={photo} />
            <LayersPanel photo={photo} />
            <Scene rig={photo.rig} />
            <Basic grade={photo.rig.grade} />
            <ColourGrading grade={photo.rig.grade} />
            <Panel title="Effects" defaultOpen={false}>
              <GradeSlider grade={photo.rig.grade} field="vignette" label="Vignette" />
            </Panel>
            <Maps photo={photo} />
          </div>
          <RenderBar photo={photo} />
        </>
      ) : (
        <div className="side-scroll"><p className="empty-line pad">Open a photo to light it.</p></div>
      )}
    </aside>
  );
}

function HistogramView() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!, ctx = canvas.getContext("2d")!;
    const paint = (h: Bins | null) => {
      const { width: w, height: ht } = canvas;
      ctx.globalCompositeOperation = "source-over";
      ctx.clearRect(0, 0, w, ht);
      if (!h) return;
      // the tallest bin but the two ends, which a clipped picture fills; where the three overlap they add up to grey
      let peak = 1;
      for (const c of [h.r, h.g, h.b]) for (let i = 2; i < 254; i++) peak = Math.max(peak, c[i]);
      ctx.globalCompositeOperation = "lighter";
      for (const [bins, colour] of [[h.r, "#961e1e"], [h.g, "#1e8c1e"], [h.b, "#2332a0"]] as const) {
        ctx.fillStyle = colour;
        ctx.beginPath();
        ctx.moveTo(0, ht);
        for (let i = 0; i < 256; i++) ctx.lineTo((i / 255) * w, ht - Math.min(1, bins[i] / peak) * (ht - 2));
        ctx.lineTo(w, ht);
        ctx.fill();
      }
    };
    stage.onHistogram = paint;
    return () => { stage.onHistogram = null; };
  }, []);
  return (
    <div className="histogram">
      <canvas ref={ref} width={512} height={144} aria-label="Histogram" />
    </div>
  );
}

function Scene({ rig }: { rig: Rig }) {
  const { updateRig, commit } = useStore.getState();
  const set = (patch: Partial<Rig>) => updateRig((r) => ({ ...r, ...patch }));
  const ambient = (patch: Partial<Rig["ambient"]>) => updateRig((r) => ({ ...r, ambient: { ...r.ambient, ...patch } }));
  return (
    <Panel title="Scene">
      <Slider label="Original" value={rig.keep} min={0} max={1} step={0.01} reset={1} format={pct} onChange={(v) => set({ keep: v })} onCommit={(v) => commit(`Original light ${pct(v)}`)} />
      <Slider label="Ambient" value={rig.ambient.intensity} min={0} max={1.5} step={0.01} reset={0.3} format={pct} disabled={rig.keep >= 1} onChange={(v) => ambient({ intensity: v })} onCommit={(v) => commit(`Ambient ${pct(v)}`)} />
      <div className="gels">
        <span className="slider-label">Sky</span>
        <ColourWell label="Ambient light from above" value={rig.ambient.sky} onChange={(sky) => ambient({ sky })} onCommit={() => commit("Sky colour")} />
        <span className="slider-label inline">Ground</span>
        <ColourWell label="Ambient light from below" value={rig.ambient.ground} onChange={(ground) => ambient({ ground })} onCommit={() => commit("Ground colour")} />
      </div>
      <Slider label="Bounce" value={rig.bounce} min={0} max={0.4} step={0.01} reset={0.12} format={pct} onChange={(v) => set({ bounce: v })} onCommit={(v) => commit(`Bounce ${pct(v)}`)} />
      <Slider label="Rim glow" value={rig.rim} min={0} max={2} step={0.01} reset={0.5} format={pct} onChange={(v) => set({ rim: v })} onCommit={(v) => commit(`Rim glow ${pct(v)}`)} />
      <Slider label="Relief" value={rig.relief} min={0} max={1} step={0.01} reset={1} format={pct} onChange={(v) => set({ relief: v })} onCommit={(v) => commit(`Relief ${pct(v)}`)} />
    </Panel>
  );
}

type Scalar = { [K in keyof Grade]: Grade[K] extends number ? K : never }[keyof Grade];

function GradeSlider({ grade, field, label, track }: { grade: Grade; field: Scalar; label: string; track?: string }) {
  const { updateGrade, commit } = useStore.getState(), exposure = field === "exposure", format = exposure ? stops : signed;
  return (
    <Slider
      label={label}
      value={grade[field]}
      min={exposure ? -4 : -100}
      max={exposure ? 4 : 100}
      step={exposure ? 0.05 : 1}
      reset={0}
      track={track}
      format={format}
      onChange={(v) => updateGrade({ [field]: v })}
      onCommit={(v) => commit(`${label} ${format(v)}`)}
    />
  );
}

function Basic({ grade }: { grade: Grade }) {
  return (
    <Panel title="Basic">
      <h4 className="group">White balance</h4>
      <GradeSlider grade={grade} field="temperature" label="Temp" track={TEMP_TRACK} />
      <GradeSlider grade={grade} field="tint" label="Tint" track={TINT_TRACK} />
      <h4 className="group">Tone</h4>
      <GradeSlider grade={grade} field="exposure" label="Exposure" />
      <GradeSlider grade={grade} field="contrast" label="Contrast" />
      <GradeSlider grade={grade} field="highlights" label="Highlights" />
      <GradeSlider grade={grade} field="shadows" label="Shadows" />
      <h4 className="group">Presence</h4>
      <GradeSlider grade={grade} field="vibrance" label="Vibrance" />
      <GradeSlider grade={grade} field="saturation" label="Saturation" />
    </Panel>
  );
}

function ColourGrading({ grade }: { grade: Grade }) {
  return (
    <Panel title="Color Grading" defaultOpen={false}>
      <div className="wheels">
        {(Object.keys(WHEELS) as WheelName[]).map((name) => <WheelControl key={name} name={name} grade={grade} />)}
      </div>
    </Panel>
  );
}

function WheelControl({ name, grade }: { name: WheelName; grade: Grade }) {
  const { updateGrade, commit } = useStore.getState(), w = grade[name], label = WHEELS[name].label;
  const ref = useRef<HTMLDivElement>(null), dragging = useRef(false);
  const move = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    let x = ((e.clientX - r.left) / r.width - 0.5) * 2, y = ((e.clientY - r.top) / r.height - 0.5) * 2;
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    updateGrade({ [name]: { ...w, x: Number(x.toFixed(3)), y: Number(y.toFixed(3)) } });
  };
  const amount = Math.hypot(w.x, w.y);
  return (
    <div className="wheel">
      <div
        ref={ref}
        className="wheel-disc"
        role="slider"
        aria-label={`${label} colour`}
        aria-valuenow={Math.round(amount * 100)}
        tabIndex={0}
        onPointerDown={(e) => { dragging.current = true; e.currentTarget.setPointerCapture(e.pointerId); move(e); }}
        onPointerMove={(e) => { if (dragging.current) move(e); }}
        onPointerUp={() => { dragging.current = false; commit(`${label} colour`); }}
        onDoubleClick={() => { updateGrade({ [name]: { x: 0, y: 0, m: 0 } }); commit(`${label} reset`); }}
      >
        <span className="wheel-puck" style={{ left: `${50 + w.x * 50}%`, top: `${50 + w.y * 50}%`, background: amount > 0.02 ? `hsl(${wheelHue(w.x, w.y)} 80% 55%)` : undefined }} />
      </div>
      <input
        type="range"
        className="wheel-level"
        aria-label={`${label} level`}
        min={-1}
        max={1}
        step={0.01}
        value={w.m}
        onChange={(e) => updateGrade({ [name]: { ...w, m: Number(e.target.value) } })}
        onPointerUp={() => commit(`${label} level`)}
        onKeyUp={() => commit(`${label} level`)}
        onDoubleClick={() => { updateGrade({ [name]: { ...w, m: 0 } }); commit(`${label} level`); }}
      />
      <span className="wheel-label">{label}</span>
    </div>
  );
}

function Maps({ photo }: { photo: Photo }) {
  const view = useStore((s) => s.view), setUi = useStore((s) => s.setUi), patchPhoto = useStore((s) => s.patchPhoto);
  const busy = useStore((s) => s.jobs.some((j) => j.photoId === photo.id));
  const { maps } = photo, have = maps.normals && maps.depth;
  return (
    <Panel title="Geometry" defaultOpen={false}>
      <div className="maps">
        {([["normals", maps.normals, "Normals"], ["depth", maps.depth, "Depth"]] as const).map(([mode, url, label]) => (
          <button key={mode} className="map" disabled={!url} aria-pressed={view === mode} onClick={() => setUi({ view: view === mode ? "lit" : mode })}>
            {url ? <img src={url} alt="" /> : <span className="map-none">none</span>}
            <span>{label}</span>
          </button>
        ))}
      </div>
      {/* not part of the look: it is how the photo's depth map is read, so it is kept with the maps and not in the history */}
      <Slider label="Depth" value={maps.range} min={0.5} max={5} step={0.05} reset={2.2} disabled={!maps.depth} onChange={(range) => patchPhoto(photo.id, { maps: { ...maps, range } })} />
      <button className="button wide" disabled={busy} onClick={() => analyze(photo.id)}>{busy ? "Working…" : have ? "Read geometry again" : "Read geometry"}</button>
    </Panel>
  );
}

function RenderBar({ photo }: { photo: Photo }) {
  const [direction, setDirection] = useState("");
  const busy = useStore((s) => s.jobs.some((j) => j.photoId === photo.id)), settings = useStore((s) => s.settings);
  return (
    <footer className="render-bar">
      <input className="field" placeholder="Direction for the render (optional)" value={direction} onChange={(e) => setDirection(e.target.value)} />
      <div className="row">
        <button className="button" onClick={resetRig} title="Back to the photo as it is"><RotateCcw size={13} strokeWidth={2} />Reset</button>
        <button className="button primary grow" disabled={busy} onClick={() => renderRelight(direction)} title={`Nano Banana 3 relights the photo from this preview · ${settings.resolution}`}>
          <WandSparkles size={14} strokeWidth={2} />
          {busy ? "Working…" : "Render"}
          <span className="button-meta">{settings.resolution}</span>
        </button>
      </div>
    </footer>
  );
}
