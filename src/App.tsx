import { useEffect, useRef, useState } from "react";
import { importFiles, removeLight, undo } from "./actions";
import { Filmstrip, KeyDialog, Toasts, TopBar } from "./components/Chrome";
import { LeftPanel } from "./components/LeftPanel";
import { RightPanel } from "./components/RightPanel";
import { Viewport } from "./components/Viewport";
import { useSelected, useStore } from "./store";

export function App() {
  const photo = useSelected();
  const fileRef = useRef<HTMLInputElement>(null), promptRef = useRef<HTMLTextAreaElement>(null);
  const [dropping, setDropping] = useState(false);
  const open = () => fileRef.current?.click();

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement, typing = el.isContentEditable || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || (el.tagName === "INPUT" && (el as HTMLInputElement).type !== "range");
      if (typing) return;
      const s = useStore.getState();
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(e.shiftKey ? -1 : 1); }
      else if (e.key === "\\") s.setUi({ view: s.view === "original" ? "lit" : "original" });
      else if (e.key.toLowerCase() === "y" && !e.metaKey && !e.ctrlKey) s.setUi({ compare: !s.compare });
      else if ((e.key === "Backspace" || e.key === "Delete") && s.selectedLightId) removeLight(s.selectedLightId);
      else if (e.key === "Escape") s.setUi(s.selectedLayerId ? { selectedLayerId: null } : { selectedLightId: null });
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  return (
    <div
      className="app"
      data-dropping={dropping || undefined}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDropping(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDropping(false); }}
      onDrop={(e) => { e.preventDefault(); setDropping(false); void importFiles([...e.dataTransfer.files]); }}
    >
      <TopBar photo={photo} onImport={open} />
      <LeftPanel photo={photo} promptRef={promptRef} />
      <Viewport photo={photo} onImport={open} onGenerate={() => promptRef.current?.focus()} />
      <RightPanel photo={photo} />
      <Filmstrip onImport={open} />
      <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { void importFiles([...(e.target.files ?? [])]); e.target.value = ""; }} />
      <KeyDialog />
      <Toasts />
    </div>
  );
}
