// The frame round the workspace: the top bar, the filmstrip, the key dialog and the toasts.

import { Download, ImagePlus, KeyRound, PenTool, Redo2, Sparkles, Sun, Undo2, Wand2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { exportPng, undo } from "../actions";
import { type Origin, type Photo, mapsFit, useStore } from "../store";
import { Check, IconButton } from "./ui";

export function TopBar({ photo, onImport }: { photo: Photo | undefined; onImport(): void }) {
  const apiKey = useStore((s) => s.apiKey), setUi = useStore((s) => s.setUi), running = useStore((s) => s.jobs.length);
  const history = useStore((s) => (photo ? s.history[photo.id] : undefined));
  return (
    <header className="topbar">
      <div className="brand">
        <svg viewBox="0 0 32 32" width="18" height="18" aria-hidden="true"><circle cx="16" cy="16" r="11" fill="none" stroke="currentColor" strokeWidth="2.5" /><path d="M16 5a11 11 0 0 1 0 22z" fill="currentColor" /></svg>
        <span>Lightstage</span>
      </div>
      <div className="topbar-title">{photo?.name}</div>
      <div className="topbar-actions">
        {running > 0 && <span className="pill">{running} running</span>}
        <IconButton label="Undo  (⌘Z)" disabled={!history || history.index <= 0} onClick={() => undo(1)}><Undo2 size={15} strokeWidth={1.5} /></IconButton>
        <IconButton label="Redo  (⇧⌘Z)" disabled={!history || history.index >= history.steps.length - 1} onClick={() => undo(-1)}><Redo2 size={15} strokeWidth={1.5} /></IconButton>
        <span className="topbar-rule" />
        <button className="button" onClick={onImport}><ImagePlus size={14} strokeWidth={2} />Open</button>
        <button className="button" disabled={!photo} onClick={exportPng} title="The preview as a PNG, at the photo's size"><Download size={14} strokeWidth={2} />Export</button>
        <button className="button" data-warn={!apiKey || undefined} onClick={() => setUi({ keyDialog: true })}>
          <KeyRound size={14} strokeWidth={2} />
          {apiKey ? "fal key saved" : "Add fal key"}
        </button>
      </div>
    </header>
  );
}

const ORIGIN: Record<Origin, { icon: typeof Sun; label: string } | null> = {
  upload: null,
  generate: { icon: Sparkles, label: "Generated" },
  edit: { icon: Wand2, label: "Edited" },
  render: { icon: Sun, label: "Relit by Nano Banana 3" },
  svg: { icon: PenTool, label: "Layered SVG" },
};

export function Filmstrip({ onImport }: { onImport(): void }) {
  const photos = useStore((s) => s.photos), selectedId = useStore((s) => s.selectedId), select = useStore((s) => s.select), removePhoto = useStore((s) => s.removePhoto);
  const busy = useStore((s) => s.jobs);
  return (
    <nav className="filmstrip" aria-label="Photos">
      <button className="film-add" onClick={onImport} aria-label="Open photos" title="Open photos"><ImagePlus size={18} strokeWidth={1.5} /></button>
      {photos.map((p) => {
        const origin = ORIGIN[p.origin], Icon = origin?.icon;
        return (
          <div key={p.id} className="film" data-selected={p.id === selectedId} data-busy={busy.some((j) => j.photoId === p.id) || undefined}>
            <button className="film-thumb" onClick={() => select(p.id)} title={p.name}>
              <img src={p.url} alt={p.name} draggable={false} style={{ aspectRatio: `${p.width} / ${p.height}` }} />
            </button>
            {Icon && <span className="film-badge" title={origin.label}><Icon size={10} strokeWidth={2} /></span>}
            {!mapsFit(p) && p.origin !== "svg" && <span className="film-flat" title="No geometry read yet">flat</span>}
            <button className="film-remove" aria-label={`Remove ${p.name}`} onClick={() => removePhoto(p.id)}><X size={11} strokeWidth={2} /></button>
          </div>
        );
      })}
    </nav>
  );
}

export function KeyDialog() {
  const open = useStore((s) => s.keyDialog), apiKey = useStore((s) => s.apiKey), settings = useStore((s) => s.settings);
  const { setUi, setApiKey, setSettings } = useStore.getState();
  const ref = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(apiKey);
  useEffect(() => {
    const d = ref.current!;
    if (open && !d.open) { setDraft(apiKey); d.showModal(); }
    if (!open && d.open) d.close();
  }, [open, apiKey]);
  return (
    <dialog ref={ref} className="dialog" onClose={() => setUi({ keyDialog: false })}>
      <form method="dialog" onSubmit={() => setApiKey(draft.trim())}>
        <h2>Your fal key</h2>
        <p>Lightstage calls fal straight from this browser with your key. It is kept in this browser's local storage and sent to fal only.</p>
        <input className="field" type="password" autoComplete="off" spellCheck={false} placeholder="key-id:key-secret" value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus />
        <p className="faint">Make one at <a href="https://fal.ai/dashboard/keys" target="_blank" rel="noreferrer">fal.ai/dashboard/keys</a>. Every generation, edit, render and geometry read is billed to it.</p>
        <Check label="Read geometry for every new picture" checked={settings.autoAnalyze} onChange={(autoAnalyze) => setSettings({ autoAnalyze })} hint="Two Nano Banana 3 calls a picture: normals and depth" />
        <div className="row end">
          {apiKey && <button type="button" className="button" onClick={() => { setApiKey(""); setDraft(""); }}>Forget key</button>}
          <button type="button" className="button" onClick={() => setUi({ keyDialog: false })}>Cancel</button>
          <button className="button primary" disabled={!draft.trim()}>Save</button>
        </div>
      </form>
    </dialog>
  );
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts), dismiss = useStore((s) => s.dismissToast);
  useEffect(() => {
    if (!toasts.length) return;
    const t = setTimeout(() => dismiss(toasts[0].id), 9000);
    return () => clearTimeout(t);
  }, [toasts, dismiss]);
  return (
    <div className="toasts" role="status">
      {toasts.map((t) => (
        <div key={t.id} className="toast" data-kind={t.kind}>
          <span>{t.text}</span>
          <IconButton label="Dismiss" onClick={() => dismiss(t.id)}><X size={13} strokeWidth={2} /></IconButton>
        </div>
      ))}
    </div>
  );
}
