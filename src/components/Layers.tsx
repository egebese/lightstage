import { ChevronDown, ChevronUp, Download, Eye, EyeOff, Layers2, RotateCcw, Shapes } from "lucide-react";
import { useState } from "react";
import { discardLayers, downloadSvg, flattenLayers, redrawSvg, splitLayers } from "../actions";
import { type Layer, isMoved } from "../lib/layers";
import { type Photo, useStore } from "../store";
import { ColourWell, IconButton, Panel, Select, Slider } from "./ui";

const COUNTS = ["3", "4", "5", "6"] as const;
const pct = (v: number) => String(Math.round(v * 100));
const signedPct = (v: number) => `${v > 0 ? "+" : ""}${Math.round(v * 100)}`;

export function LayersPanel({ photo }: { photo: Photo }) {
  // open by itself once there are layers to show
  return (
    <Panel key={photo.layers ? "stack" : "whole"} title="Layers" defaultOpen={!!photo.layers}>
      {photo.layers ? <Stack photo={photo} layers={photo.layers} /> : <Split photo={photo} />}
    </Panel>
  );
}

function Split({ photo }: { photo: Photo }) {
  const [count, setCount] = useState<(typeof COUNTS)[number]>("4"), [names, setNames] = useState("");
  const busy = useStore((s) => s.jobs.some((j) => j.photoId === photo.id));
  const described = names.split("\n").map((n) => n.trim()).filter(Boolean);
  return (
    <>
      <p className="empty-line">Nano Banana 3 cuts the photo's things out as layers and paints the background in behind them. Hide, move, scale or fade each, then light the result. It redraws what it cuts, so the layers come out near the photo, not identical to it.</p>
      <textarea
        className="field prompt small"
        rows={3}
        placeholder={"Optional: name the layers, one a line, background first\nempty room\nthe woman\nthe stool"}
        value={names}
        onChange={(e) => setNames(e.target.value)}
      />
      <div className="row">
        <Select label="Layers" value={count} options={COUNTS} onChange={(v) => setCount(v)} />
        <button className="button grow tall" disabled={busy || (described.length > 0 && described.length < 3)} onClick={() => splitLayers(Number(count), described)}>
          <Layers2 size={14} strokeWidth={2} />
          {busy ? "Working…" : "Split into layers"}
        </button>
      </div>
      {described.length > 0 && described.length < 3 && <p className="faint">Name at least three layers, or none.</p>}
    </>
  );
}

function Stack({ photo, layers }: { photo: Photo; layers: Layer[] }) {
  const selectedId = useStore((s) => s.selectedLayerId), setUi = useStore((s) => s.setUi), updateLayer = useStore((s) => s.updateLayer), patchPhoto = useStore((s) => s.patchPhoto);
  const selected = layers.find((l) => l.id === selectedId), vector = !!photo.svg;
  const swap = (i: number, j: number) => {
    const next = [...layers];
    [next[i], next[j]] = [next[j], next[i]];
    patchPhoto(photo.id, { layers: next });
  };
  return (
    <>
      <ul className="lights layers">
        {layers.map((l, i) => ({ l, i })).reverse().map(({ l, i }) => (
          <li key={l.id} data-selected={l.id === selectedId} data-off={!l.visible} onClick={() => setUi({ selectedLayerId: l.id === selectedId ? null : l.id })}>
            <IconButton label={l.visible ? "Hide" : "Show"} onClick={(e) => { e.stopPropagation(); updateLayer(photo.id, l.id, { visible: !l.visible }); }}>
              {l.visible ? <Eye size={13} strokeWidth={1.5} /> : <EyeOff size={13} strokeWidth={1.5} />}
            </IconButton>
            {l.url ? <img className="layer-thumb" src={l.url} alt="" draggable={false} /> : <span className="layer-thumb vector"><Shapes size={12} strokeWidth={1.5} /></span>}
            <span className="light-name">{l.name}</span>
            <span className="light-meta">{isMoved(l) ? "edited" : ""}</span>
            <IconButton label="Bring forward" disabled={i === layers.length - 1} onClick={(e) => { e.stopPropagation(); swap(i, i + 1); }}><ChevronUp size={13} strokeWidth={1.5} /></IconButton>
            <IconButton label="Send backward" disabled={i === 0} onClick={(e) => { e.stopPropagation(); swap(i, i - 1); }}><ChevronDown size={13} strokeWidth={1.5} /></IconButton>
          </li>
        ))}
      </ul>
      {selected && <LayerControls photo={photo} layer={selected} />}
      {photo.texts && photo.texts.length > 0 && (
        <>
          <h4 className="group">Text</h4>
          {photo.texts.map((t, i) => {
            const set = (patch: Partial<typeof t>) => patchPhoto(photo.id, { texts: photo.texts!.map((o, j) => (j === i ? { ...o, ...patch } : o)) });
            return (
              <div key={i} className="row text-row">
                <input className="field" aria-label={`Text ${i + 1}`} value={t.content} onChange={(e) => set({ content: e.target.value })} />
                <ColourWell label="Text colour" value={t.fill ?? t.drawn} onChange={(fill) => set({ fill })} />
              </div>
            );
          })}
        </>
      )}
      <div className="row wrap top-gap">
        <button className="button grow" onClick={flattenLayers} title="The layers as they stand, as one new photo to light and render"><Layers2 size={13} strokeWidth={2} />Flatten to photo</button>
        {vector && <button className="button" onClick={downloadSvg} title="The SVG with these edits"><Download size={13} strokeWidth={2} />SVG</button>}
        <IconButton label={vector ? "Back to the SVG as it was drawn" : "Discard the layers: back to the photo in one piece"} onClick={() => (vector ? redrawSvg(photo) : discardLayers(photo))}>
          <RotateCcw size={13} strokeWidth={1.5} />
        </IconButton>
      </div>
    </>
  );
}

function LayerControls({ photo, layer }: { photo: Photo; layer: Layer }) {
  const updateLayer = useStore((s) => s.updateLayer), set = (patch: Partial<Layer>) => updateLayer(photo.id, layer.id, patch);
  return (
    <div className="light-controls">
      <div className="row">
        <input className="field" aria-label="Layer name" value={layer.name} onChange={(e) => set({ name: e.target.value })} />
        <IconButton label="Reset this layer" disabled={!isMoved(layer)} onClick={() => set({ x: 0, y: 0, scale: 1, opacity: 1 })}><RotateCcw size={13} strokeWidth={1.5} /></IconButton>
      </div>
      <Slider label="Opacity" value={layer.opacity} min={0} max={1} step={0.01} reset={1} format={pct} onChange={(opacity) => set({ opacity })} />
      <Slider label="Move X" value={layer.x} min={-1} max={1} step={0.002} reset={0} format={signedPct} onChange={(x) => set({ x })} />
      <Slider label="Move Y" value={layer.y} min={-1} max={1} step={0.002} reset={0} format={signedPct} onChange={(y) => set({ y })} />
      <Slider label="Scale" value={layer.scale} min={0.1} max={3} step={0.01} reset={1} format={pct} onChange={(scale) => set({ scale })} />
    </div>
  );
}
