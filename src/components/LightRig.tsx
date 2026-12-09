import { Eye, EyeOff, Lightbulb, Sun, Trash2 } from "lucide-react";
import { useRef } from "react";
import { addLight, analyze, removeLight } from "../actions";
import { type Light, MAX_LIGHTS, discToLight, isBehind, kelvinToHex, lightSummary, lightToDisc, wrapAzimuth } from "../lib/rig";
import { type Photo, mapsFit, useStore } from "../store";
import { Check, ColourWell, IconButton, Panel, Segmented, Slider } from "./ui";

const GELS = ["#ff4f6a", "#ff9a3c", "#ffd23f", "#6fe07a", "#3fd0e0", "#4b7bff", "#a56bff", "#ff5cb0"];
const KELVIN_TRACK = `linear-gradient(90deg, ${[1800, 2700, 3600, 4800, 6500, 9000, 12000].map(kelvinToHex).join(", ")})`;
const pct = (v: number) => String(Math.round(v * 100));
const deg = (v: number) => `${Math.round(v)}°`;

export function LightRig({ photo }: { photo: Photo }) {
  const selectedId = useStore((s) => s.selectedLightId), setUi = useStore((s) => s.setUi), updateLight = useStore((s) => s.updateLight), commit = useStore((s) => s.commit);
  const busy = useStore((s) => s.jobs.some((j) => j.photoId === photo.id));
  const { lights } = photo.rig, selected = lights.find((l) => l.id === selectedId), full = lights.length >= MAX_LIGHTS;
  const mapped = mapsFit(photo), moved = !mapped && !!photo.maps.normals && !!photo.maps.depth;
  return (
    <Panel
      title="Light Rig"
      actions={
        <>
          <IconButton label="Add distant light (sun, moon)" disabled={full} onClick={() => addLight("distant")}><Sun size={14} strokeWidth={1.5} /></IconButton>
          <IconButton label="Add lamp (near, falls off)" disabled={full} onClick={() => addLight("lamp")}><Lightbulb size={14} strokeWidth={1.5} /></IconButton>
        </>
      }
    >
      {!mapped && (
        <div className="notice">
          <p>{moved ? "The picture in layers is not the one the geometry was read from, so the lights fall flat. Read it again for the picture as it stands." : "Lights need the shape of the scene. Nano Banana 3 draws its normals and depth once per photo."}</p>
          <button className="button" disabled={busy} onClick={() => analyze(photo.id)}>{busy ? "Working…" : "Read geometry"}</button>
        </div>
      )}
      {lights.length === 0 ? (
        <p className="empty-line">No lights. Add one above or pick a look on the left.</p>
      ) : (
        <ul className="lights">
          {lights.map((l) => (
            <li key={l.id} data-selected={l.id === selectedId} data-off={!l.enabled} onClick={() => setUi({ selectedLightId: l.id })}>
              <IconButton
                label={l.enabled ? "Turn off" : "Turn on"}
                onClick={(e) => { e.stopPropagation(); updateLight(l.id, { enabled: !l.enabled }); commit(`${l.name} ${l.enabled ? "off" : "on"}`); }}
              >
                {l.enabled ? <Eye size={13} strokeWidth={1.5} /> : <EyeOff size={13} strokeWidth={1.5} />}
              </IconButton>
              <span className="light-dot" style={{ background: l.color }} />
              <span className="light-name">{l.name}</span>
              <span className="light-meta">{lightSummary(l)}</span>
              {l.type === "lamp" ? <Lightbulb size={12} strokeWidth={1.5} className="light-kind" /> : <Sun size={12} strokeWidth={1.5} className="light-kind" />}
              <IconButton label="Remove light" onClick={(e) => { e.stopPropagation(); removeLight(l.id); }}><Trash2 size={13} strokeWidth={1.5} /></IconButton>
            </li>
          ))}
        </ul>
      )}
      {lights.length > 0 && <Dome lights={lights} selectedId={selectedId} />}
      {selected && <LightControls light={selected} />}
    </Panel>
  );
}

/** The sphere of directions round the subject, seen from the camera: a light is dragged to where it shines from. */
function Dome({ lights, selectedId }: { lights: Light[]; selectedId: string | null }) {
  const ref = useRef<SVGSVGElement>(null), dragging = useRef<string | null>(null);
  const { setUi, updateLight, commit } = useStore.getState();
  const move = (e: React.PointerEvent, id: string) => {
    const r = ref.current!.getBoundingClientRect(), light = lights.find((l) => l.id === id);
    if (!light) return;
    // the viewBox is 2.4 wide and the sphere's radius is 1
    const x = ((e.clientX - r.left) / r.width - 0.5) * 2.4, y = ((e.clientY - r.top) / r.height - 0.5) * 2.4;
    updateLight(id, discToLight(x, y, isBehind(light.azimuth)));
  };
  const meridians = [30, 60].map((a) => Math.sin((a * Math.PI) / 180)), parallels = [30, 60].map((a) => Math.sin((a * Math.PI) / 180));
  return (
    <div className="dome">
      <svg
        ref={ref}
        viewBox="-1.2 -1.2 2.4 2.4"
        onPointerDown={(e) => {
          const id = (e.target as Element).closest<SVGGElement>("[data-light]")?.dataset.light ?? selectedId;
          if (!id) return;
          dragging.current = id;
          e.currentTarget.setPointerCapture(e.pointerId);
          setUi({ selectedLightId: id });
          move(e, id);
        }}
        onPointerMove={(e) => { if (dragging.current) move(e, dragging.current); }}
        onPointerUp={() => { if (dragging.current) commit("Move light"); dragging.current = null; }}
      >
        <circle r="1" className="dome-ball" />
        {meridians.map((rx) => <ellipse key={`m${rx}`} rx={rx} ry="1" className="dome-grid" />)}
        {parallels.flatMap((y) => [y, -y]).map((y) => { const w = Math.sqrt(1 - y * y); return <line key={`p${y}`} x1={-w} x2={w} y1={y} y2={y} className="dome-grid" />; })}
        <line x1="-1" x2="1" className="dome-axis" />
        <line y1="-1" y2="1" className="dome-axis" />
        {lights.map((l) => {
          const p = lightToDisc(l.azimuth, l.elevation), behind = isBehind(l.azimuth);
          return (
            <g key={l.id} data-light={l.id} data-selected={l.id === selectedId} data-off={!l.enabled} className="dome-light" transform={`translate(${p.x} ${p.y})`}>
              <circle r="0.2" className="dome-hit" />
              {l.id === selectedId && <circle r="0.15" className="dome-ring" />}
              <circle r="0.085" fill={behind ? "none" : l.color} stroke={l.color} strokeWidth={behind ? 0.04 : 0} strokeDasharray={behind ? "0.06 0.04" : undefined} />
            </g>
          );
        })}
      </svg>
      <dl className="dome-legend">
        <dt>Drag</dt><dd>a light to where it shines from, seen from the camera.</dd>
        <dt>Dashed</dt><dd>lights stand behind the subject.</dd>
      </dl>
    </div>
  );
}

function LightControls({ light }: { light: Light }) {
  const { updateLight, commit } = useStore.getState();
  const set = (patch: Partial<Light>) => updateLight(light.id, patch);
  const done = (what: string) => commit(`${light.name}: ${what}`);
  const behind = isBehind(light.azimuth);
  return (
    <div className="light-controls">
      <div className="row">
        <Segmented
          label="Kind of light"
          value={light.type}
          options={[{ value: "distant", label: "Distant", title: "Parallel light, even over the scene: sun, moon" }, { value: "lamp", label: "Lamp", title: "A near source that falls off with distance" }]}
          onChange={(type) => { set({ type }); done(type); }}
        />
        <Segmented
          label="Side"
          value={behind ? "back" : "front"}
          options={[{ value: "front", label: "Front" }, { value: "back", label: "Behind" }]}
          onChange={(side) => { if ((side === "back") !== behind) { set({ azimuth: wrapAzimuth(180 - light.azimuth) }); done(side === "back" ? "behind" : "in front"); } }}
        />
      </div>
      <Slider label="Azimuth" value={light.azimuth} min={-180} max={180} reset={0} format={deg} onChange={(v) => set({ azimuth: v })} onCommit={(v) => done(`azimuth ${deg(v)}`)} />
      <Slider label="Elevation" value={light.elevation} min={-90} max={90} reset={30} format={deg} onChange={(v) => set({ elevation: v })} onCommit={(v) => done(`elevation ${deg(v)}`)} />
      {light.type === "lamp" && (
        <Slider label="Distance" value={light.distance} min={0.4} max={6} step={0.05} reset={2.5} onChange={(v) => set({ distance: v })} onCommit={(v) => done(`distance ${v}`)} />
      )}
      <Slider label="Intensity" value={light.intensity} min={0} max={4} step={0.01} reset={1.2} onChange={(v) => set({ intensity: v })} onCommit={(v) => done(`intensity ${v}`)} />
      <Slider
        label="Temp"
        value={light.kelvin ?? 5600}
        min={1800}
        max={12000}
        step={50}
        reset={5600}
        track={KELVIN_TRACK}
        format={(v) => (light.kelvin === null ? "gel" : `${v} K`)}
        onChange={(v) => set({ kelvin: v, color: kelvinToHex(v) })}
        onCommit={(v) => done(`${v} K`)}
      />
      <div className="gels">
        <span className="slider-label">Gel</span>
        <ColourWell label="Any colour" value={light.color} onChange={(color) => set({ color, kelvin: null })} onCommit={() => done("colour")} />
        {GELS.map((c) => (
          <button key={c} className="gel" aria-label={`Gel ${c}`} aria-pressed={light.kelvin === null && light.color === c} style={{ background: c }} onClick={() => { set({ color: c, kelvin: null }); done("gel"); }} />
        ))}
      </div>
      <Slider label="Softness" value={light.softness} min={0} max={1} step={0.01} reset={0.3} format={pct} onChange={(v) => set({ softness: v })} onCommit={(v) => done(`softness ${pct(v)}`)} />
      {light.type === "lamp" && (
        <Slider label="Focus" value={light.focus} min={0} max={1} step={0.01} reset={0.15} format={pct} onChange={(v) => set({ focus: v })} onCommit={(v) => done(`focus ${pct(v)}`)} />
      )}
      <Check label="Casts shadows" checked={light.shadows} onChange={(shadows) => { set({ shadows }); done(shadows ? "shadows on" : "shadows off"); }} />
    </div>
  );
}
