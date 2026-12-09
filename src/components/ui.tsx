import { ChevronDown } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

export function Panel({ title, children, actions, defaultOpen = true }: { title: string; children: ReactNode; actions?: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="panel" data-open={open}>
      <header className="panel-head">
        <button className="panel-title" onClick={() => setOpen(!open)} aria-expanded={open}>
          <ChevronDown size={12} strokeWidth={2} className="panel-chevron" />
          {title}
        </button>
        {actions && <div className="panel-actions">{actions}</div>}
      </header>
      {open && <div className="panel-body">{children}</div>}
    </section>
  );
}

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** The value a double click on the label goes back to. */
  reset?: number;
  /** A CSS gradient for the track, for sliders that say a colour. */
  track?: string;
  format?: (v: number) => string;
  disabled?: boolean;
  onChange(v: number): void;
  /** The control was let go: the value is final. */
  onCommit?(v: number): void;
}

const plain = (v: number) => String(Number(v.toFixed(2)));

export function Slider({ label, value, min, max, step = 1, reset, track, format = plain, disabled, onChange, onCommit }: SliderProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const latest = useRef(value);
  latest.current = value;
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  const enter = () => {
    const v = draft === null ? Number.NaN : Number.parseFloat(draft.replace(",", "."));
    setDraft(null);
    if (Number.isFinite(v) && clamp(v) !== value) { onChange(clamp(v)); onCommit?.(clamp(v)); }
  };
  return (
    <div className="slider" data-disabled={disabled || undefined}>
      <span
        className="slider-label"
        title={reset === undefined ? undefined : "Double-click to reset"}
        onDoubleClick={() => { if (reset !== undefined && reset !== value) { onChange(reset); onCommit?.(reset); } }}
      >
        {label}
      </span>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        data-track={track ? "colour" : undefined}
        style={track ? { backgroundImage: track } : undefined}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={() => onCommit?.(latest.current)}
        onKeyUp={() => onCommit?.(latest.current)}
      />
      <input
        className="slider-value"
        aria-label={`${label} value`}
        disabled={disabled}
        value={draft ?? format(value)}
        onFocus={(e) => { setDraft(plain(value)); requestAnimationFrame(() => e.target.select()); }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={enter}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { setDraft(null); requestAnimationFrame(() => e.currentTarget.blur()); } }}
      />
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: ReactNode; title?: string }[]; onChange(v: T): void; label: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} role="radio" aria-checked={o.value === value} title={o.title} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function IconButton({ label, active, children, ...rest }: { label: string; active?: boolean; children: ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button className="icon-button" aria-label={label} title={label} aria-pressed={active} {...rest}>
      {children}
    </button>
  );
}

/** A colour well: the swatch is the native picker. `onCommit` when the picker closes. */
export function ColourWell({ label, value, onChange, onCommit }: { label: string; value: string; onChange(v: string): void; onCommit?(): void }) {
  const ref = useRef<HTMLInputElement>(null);
  // `change` (not React's onChange, which is `input`) fires once, when the picker is done
  useEffect(() => {
    const el = ref.current;
    if (!el || !onCommit) return;
    el.addEventListener("change", onCommit);
    return () => el.removeEventListener("change", onCommit);
  }, [onCommit]);
  return (
    <label className="well" title={label}>
      <input ref={ref} type="color" aria-label={label} value={value} onInput={(e) => onChange(e.currentTarget.value)} />
      <span style={{ background: value }} />
    </label>
  );
}

export function Check({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange(v: boolean): void; hint?: string }) {
  return (
    <label className="check" title={hint}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export function Select<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly T[] | readonly { value: T; label: string }[]; onChange(v: T): void }) {
  return (
    <label className="select">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => {
          const v = typeof o === "string" ? o : o.value;
          return <option key={v} value={v}>{typeof o === "string" ? o : o.label}</option>;
        })}
      </select>
    </label>
  );
}
