import { PenTool, Sparkles, Wand2 } from "lucide-react";
import { type RefObject, useState } from "react";
import { applyPreset, drawVector, editImage, generateImage } from "../actions";
import type { Resolution, Thinking } from "../lib/fal";
import { PRESETS, PRESET_GROUPS, type Preset } from "../lib/presets";
import { type Photo, useStore } from "../store";
import { Check, Panel, Segmented, Select } from "./ui";

const ASPECTS: readonly string[] = ["auto", "1:1", "3:2", "2:3", "4:3", "3:4", "4:5", "16:9", "9:16", "21:9"];
const RESOLUTIONS: readonly Resolution[] = ["1K", "2K", "4K"];
const THINKING: readonly Thinking[] = ["minimal", "medium", "high"];
type Mode = "generate" | "edit" | "vector";
const MODES: { value: Mode; label: string; title: string }[] = [
  { value: "generate", label: "Generate", title: "A new picture from words" },
  { value: "edit", label: "Edit", title: "Change the open photo with words" },
  { value: "vector", label: "Vector", title: "A graphic drawn as a layered SVG: its elements are layers, its text stays text" },
];
const PLACEHOLDER: Record<Mode, string> = {
  generate: "The picture: subject, place, lens, mood…",
  edit: "What to change in the open photo: “make the coat dark green”, “remove the stool”…",
  vector: "The graphic: a poster, a logo, a card, with the words it should carry…",
};
const ACTION: Record<Mode, { label: string; icon: typeof Sparkles }> = {
  generate: { label: "Generate", icon: Sparkles },
  edit: { label: "Edit photo", icon: Wand2 },
  vector: { label: "Draw SVG", icon: PenTool },
};

export function LeftPanel({ photo, promptRef }: { photo: Photo | undefined; promptRef: RefObject<HTMLTextAreaElement | null> }) {
  return (
    <aside className="side side-left">
      <div className="side-scroll">
        <Create photo={photo} promptRef={promptRef} />
        <Looks photo={photo} />
        <HistoryList photo={photo} />
      </div>
    </aside>
  );
}

function Create({ photo, promptRef }: { photo: Photo | undefined; promptRef: RefObject<HTMLTextAreaElement | null> }) {
  const [mode, setMode] = useState<Mode>("generate");
  const [texts, setTexts] = useState<Record<Mode, string>>({ generate: "", edit: "", vector: "" });
  const [withRig, setWithRig] = useState(true), [withPhoto, setWithPhoto] = useState(false);
  const settings = useStore((s) => s.settings), setSettings = useStore((s) => s.setSettings);
  const editing = mode === "edit", text = texts[mode], Icon = ACTION[mode].icon;
  const busy = useStore((s) => s.jobs.some((j) => (editing ? j.photoId === photo?.id : j.photoId === null)));
  const lit = !!photo?.rig.lights.length;
  const run = () => (editing ? editImage(text) : mode === "vector" ? drawVector(text, withPhoto) : generateImage(text, withRig));
  return (
    <Panel title="Create">
      <Segmented label="Create" value={mode} options={MODES} onChange={(v) => setMode(v)} />
      <textarea
        ref={mode === "generate" ? promptRef : undefined}
        className="field prompt"
        rows={4}
        placeholder={PLACEHOLDER[mode]}
        value={text}
        onChange={(e) => setTexts({ ...texts, [mode]: e.target.value })}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) run(); }}
      />
      <div className="row">
        {!editing && <Select label="Aspect" value={settings.aspectRatio} options={ASPECTS} onChange={(aspectRatio) => setSettings({ aspectRatio })} />}
        <Select label="Size" value={settings.resolution} options={RESOLUTIONS} onChange={(resolution) => setSettings({ resolution })} />
        <Select label="Thinking" value={settings.thinking} options={THINKING} onChange={(thinking) => setSettings({ thinking })} />
      </div>
      {mode === "generate" && lit && <Check label="Light it with the open photo's rig" checked={withRig} onChange={setWithRig} hint="The rig is added to the prompt in words" />}
      {mode === "vector" && photo && <Check label="Use the open photo as a reference" checked={withPhoto} onChange={setWithPhoto} />}
      <button className="button primary wide" disabled={busy || !text.trim() || (editing && !photo)} onClick={run}>
        <Icon size={14} strokeWidth={2} />
        {busy ? "Working…" : ACTION[mode].label}
      </button>
    </Panel>
  );
}

// A look as a lit ball: the key's colour where the key stands, falling to the look's shade.
function ball(p: Preset) {
  const key = p.lights.reduce((a, b) => (b.intensity > a.intensity ? b : a));
  const a = (key.azimuth * Math.PI) / 180, e = (key.elevation * Math.PI) / 180, back = Math.cos(a) < 0;
  const x = 50 + Math.sin(a) * Math.cos(e) * (back ? 52 : 34), y = 50 - Math.sin(e) * (back ? 52 : 34);
  return `radial-gradient(circle at ${x.toFixed(0)}% ${y.toFixed(0)}%, ${p.swatch[0]} 0%, ${p.swatch[0]} ${back ? 8 : 14}%, ${p.swatch[1]} ${back ? 46 : 78}%)`;
}

function Looks({ photo }: { photo: Photo | undefined }) {
  const look = photo?.rig.look;
  return (
    <Panel title="Looks">
      {PRESET_GROUPS.map((group) => (
        <div key={group} className="looks">
          <h4 className="group">{group}</h4>
          <div className="looks-grid">
            {PRESETS.filter((p) => p.group === group).map((p) => (
              <button key={p.id} className="look" disabled={!photo} aria-pressed={look === p.name} onClick={() => applyPreset(p)}>
                <span className="look-ball" style={{ background: ball(p) }} />
                <span className="look-name">{p.name}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </Panel>
  );
}

function HistoryList({ photo }: { photo: Photo | undefined }) {
  const history = useStore((s) => (photo ? s.history[photo.id] : undefined)), jumpTo = useStore((s) => s.jumpTo);
  return (
    <Panel title="History">
      {!history ? (
        <p className="empty-line">Nothing yet.</p>
      ) : (
        <ol className="history">
          {history.steps.map((step, i) => ({ step, i })).reverse().map(({ step, i }) => (
            <li key={i}>
              <button aria-current={i === history.index} data-undone={i > history.index} onClick={() => jumpTo(i)}>{step.label}</button>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}
