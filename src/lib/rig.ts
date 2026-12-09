// The light rig: plain data, the same shape the relight harness uses (viewer/presets.js), cut down to what a still needs.
//
//   keep      0..1  how much of the light the photo was shot under stays (1 = the source untouched, lights only add)
//   ambient   light from everywhere: sky colour from above, ground colour from below
//   bounce    0..0.4  how much of what the lights reach comes back as fill on the sides they do not
//   rim       0..2  how much light from behind glows along edges
//   relief    0..1  how much of the estimated surface relief the lights see (0 = a flat card)
//   lights[]  azimuth 0 = from the camera, 90 = from the right, 180 = from behind; elevation up from the horizon;
//             distance in working distances (lamps only); intensity 1 = as bright as the source's own lit side;
//             softness 0 = point, 1 = huge source; focus 0 = wide, 1 = tight beam (lamps only)

export type LightType = "distant" | "lamp";

export interface Light {
  id: string;
  name: string;
  type: LightType;
  enabled: boolean;
  azimuth: number;
  elevation: number;
  distance: number;
  intensity: number;
  color: string;
  /** Set while the colour comes from the temperature slider; null once a gel colour is picked. */
  kelvin: number | null;
  softness: number;
  focus: number;
  shadows: boolean;
}

export interface Ambient {
  intensity: number;
  sky: string;
  ground: string;
  groundLevel: number;
}

/** A colour-wheel puck: x right, y down, |v| <= 1 is hue and amount; m -1..1 is the master level. */
export interface Wheel {
  x: number;
  y: number;
  m: number;
}

/** Lightroom-scale values: everything -100..100 except exposure (stops). */
export interface Grade {
  temperature: number;
  tint: number;
  exposure: number;
  contrast: number;
  highlights: number;
  shadows: number;
  vibrance: number;
  saturation: number;
  lift: Wheel;
  gamma: Wheel;
  gain: Wheel;
  vignette: number;
}

export interface Rig {
  /** The preset this rig started from, as a name for the prompt and the UI. */
  look: string | null;
  keep: number;
  ambient: Ambient;
  bounce: number;
  rim: number;
  relief: number;
  lights: Light[];
  grade: Grade;
}

export const MAX_LIGHTS = 4;

export const neutralGrade = (): Grade => ({
  temperature: 0, tint: 0, exposure: 0, contrast: 0, highlights: 0, shadows: 0, vibrance: 0, saturation: 0,
  lift: { x: 0, y: 0, m: 0 }, gamma: { x: 0, y: 0, m: 0 }, gain: { x: 0, y: 0, m: 0 }, vignette: 0,
});

export const neutralRig = (): Rig => ({
  look: null,
  keep: 1,
  ambient: { intensity: 0.3, sky: "#ffffff", ground: "#ffffff", groundLevel: 0.5 },
  bounce: 0.12,
  rim: 0.5,
  relief: 1,
  lights: [],
  grade: neutralGrade(),
});

let seq = 0;
export const uid = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${(seq++).toString(36)}`;

export function makeLight(type: LightType, patch: Partial<Light> = {}): Light {
  return {
    id: uid("l"),
    name: type === "lamp" ? "Lamp" : "Distant",
    type,
    enabled: true,
    azimuth: -40,
    elevation: 30,
    distance: type === "lamp" ? 2.5 : 3,
    intensity: 1.2,
    color: kelvinToHex(5600),
    kelvin: 5600,
    softness: type === "lamp" ? 0.5 : 0.2,
    focus: 0.15,
    shadows: true,
    ...patch,
  };
}

// ---------- geometry

const RAD = Math.PI / 180;

/** Unit vector towards the light in camera space: +x right, +y up, +z towards the camera. */
export function lightDir(azimuth: number, elevation: number): [number, number, number] {
  const a = azimuth * RAD, e = elevation * RAD;
  return [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];
}

export const isBehind = (azimuth: number) => Math.abs(wrapAzimuth(azimuth)) > 90;

export function wrapAzimuth(a: number) {
  return ((((a + 180) % 360) + 360) % 360) - 180;
}

/** Where a light stands on the placement disc (the sphere seen from the camera): x right, y down, both -1..1. */
export function lightToDisc(azimuth: number, elevation: number): { x: number; y: number } {
  const [x, y] = lightDir(azimuth, elevation);
  return { x, y: -y };
}

/** The inverse: a point on the disc back to azimuth and elevation, on the front or the back half of the sphere. */
export function discToLight(x: number, y: number, behind: boolean): { azimuth: number; elevation: number } {
  const r = Math.hypot(x, y);
  if (r > 1) { x /= r; y /= r; }
  const elevation = Math.asin(Math.max(-1, Math.min(1, -y))) / RAD;
  const c = Math.cos(elevation * RAD);
  const front = c < 1e-4 ? 0 : Math.asin(Math.max(-1, Math.min(1, x / c))) / RAD;
  const azimuth = behind ? wrapAzimuth(180 - front) : front;
  return { azimuth: Math.round(azimuth), elevation: Math.round(elevation) };
}

// ---------- colour

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function rgbToHex(r: number, g: number, b: number) {
  const c = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

/** Black-body colour at a temperature, brightest channel at 1 (Tanner Helland's fit, 1000..40000 K). */
export function kelvinToHex(k: number) {
  const t = Math.max(1000, Math.min(40000, k)) / 100;
  const r = t <= 66 ? 255 : 329.698727446 * Math.pow(t - 60, -0.1332047592);
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * Math.pow(t - 60, -0.0755148492);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  const m = Math.max(r, g, b);
  return rgbToHex(r / m, g / m, b / m);
}

// ---------- the colour wheels (grade.js of the harness): a puck moves a tone range's colour without moving its level

const TAU = Math.PI * 2;
export const WHEELS = {
  lift: { base: 0, k: 0.12, mr: 0.1, label: "Shadows" },
  gamma: { base: 1, k: 0.25, mr: 0.4, label: "Midtones" },
  gain: { base: 1, k: 0.25, mr: 0.4, label: "Highlights" },
} as const;
export type WheelName = keyof typeof WHEELS;

export function wheelRgb(name: WheelName, w: Wheel): [number, number, number] {
  const { base, k, mr } = WHEELS[name], a = Math.min(Math.hypot(w.x, w.y), 1), th = Math.atan2(w.x, -w.y);
  return [0, 1, 2].map((i) => base + w.m * mr + k * a * Math.cos(th - (TAU * i) / 3)) as [number, number, number];
}

/** The hue a puck position stands for, as a CSS colour (for the puck and the wheel's rim). */
export function wheelHue(x: number, y: number) {
  return ((Math.atan2(x, -y) / RAD) + 360) % 360;
}

// ---------- words: the rig as a model reads it. The light is said on the surfaces it falls on, never as a thing in
// the picture: a described sun is drawn into the sky.

function sideWords(azimuth: number) {
  const a = wrapAzimuth(azimuth), side = a < 0 ? "left" : "right", m = Math.abs(a);
  if (m < 18) return "from the front, close to the camera axis";
  if (m < 65) return `from the front at frame ${side}, three-quarter`;
  if (m < 112) return `square from the side at frame ${side}`;
  if (m < 160) return `from behind at frame ${side}`;
  return "from directly behind the subject";
}

function heightWords(elevation: number) {
  if (elevation < -12) return "from below";
  if (elevation < 14) return "low, about eye level";
  if (elevation < 40) return "from above eye level";
  if (elevation < 68) return "steeply from high above";
  return "from overhead";
}

function hueName(hex: string) {
  const [r, g, b] = hexToRgb(hex), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (d < 0.1) return "neutral white";
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  const pale = d / mx < 0.35 ? "pale " : "";
  const names: [number, string][] = [[15, "red"], [40, "orange"], [62, "amber yellow"], [95, "lime"], [150, "green"], [178, "teal"], [200, "cyan"], [250, "blue"], [285, "violet"], [325, "magenta"], [346, "pink"], [361, "red"]];
  return pale + names.find(([end]) => h < end)![1];
}

function colourWords(l: Light) {
  if (l.kelvin === null) return `${hueName(l.color)} (${l.color})`;
  const k = l.kelvin;
  const name = k < 2400 ? "deep orange, candle-like" : k < 3600 ? "warm tungsten amber" : k < 4800 ? "warm white" : k < 6200 ? "neutral daylight white" : k < 8200 ? "cool bluish white" : "cold blue";
  return `${name} (${Math.round(k / 50) * 50} K)`;
}

function describeLight(l: Light, role: string) {
  const strength = l.intensity < 0.4 ? "faint" : l.intensity < 0.9 ? "moderate" : l.intensity < 1.7 ? "strong" : "very strong, dominant";
  const quality = l.softness < 0.25 ? "hard, with crisp-edged shadows" : l.softness < 0.6 ? "medium-soft" : "very soft and diffused, with barely any shadow edge";
  const kind = l.type === "distant"
    ? "parallel like sunlight, even across the whole scene"
    : `a nearby source ${l.distance < 1.5 ? "very close to the subject" : l.distance < 3 ? "a short distance away" : "at a distance"}, falling off into darkness${l.focus > 0.5 ? " in a tight spot pool" : ""}`;
  const shadow = l.shadows ? "" : " It casts no visible shadows.";
  return `${role}: ${strength} ${colourWords(l)} light falls on the surfaces that face it, ${sideWords(l.azimuth)}, ${heightWords(l.elevation)}; ${quality}; ${kind}.${shadow}`;
}

const signed = (v: number, unit = "") => `${v > 0 ? "+" : ""}${v}${unit}`;

function describeGrade(g: Grade) {
  const out: string[] = [];
  if (Math.abs(g.temperature) >= 5) out.push(g.temperature > 0 ? "warmer white balance" : "cooler white balance");
  if (Math.abs(g.tint) >= 5) out.push(g.tint > 0 ? "a magenta tint" : "a green tint");
  if (Math.abs(g.exposure) >= 0.1) out.push(`${signed(Number(g.exposure.toFixed(2)))} stops of exposure`);
  if (Math.abs(g.contrast) >= 5) out.push(g.contrast > 0 ? "more contrast" : "less contrast");
  if (Math.abs(g.highlights) >= 5) out.push(g.highlights > 0 ? "brighter highlights" : "recovered highlights");
  if (Math.abs(g.shadows) >= 5) out.push(g.shadows > 0 ? "lifted shadows" : "deeper shadows");
  if (g.saturation <= -90) out.push("black and white");
  else if (Math.abs(g.saturation) >= 5) out.push(g.saturation > 0 ? "more saturated colour" : "muted colour");
  if (Math.abs(g.vibrance) >= 5) out.push(g.vibrance > 0 ? "more vibrant colour" : "less vibrant colour");
  if (g.vignette <= -5) out.push("darkened corners");
  return out;
}

/** The rig in words for the image model. */
export function describeRig(rig: Rig): string {
  const lights = rig.lights.filter((l) => l.enabled && l.intensity > 0.01);
  const lines: string[] = [];
  if (rig.look) lines.push(`Overall look: ${rig.look}.`);
  lines.push(
    rig.keep > 0.85 ? "Keep the existing lighting of the scene and add to it." :
    rig.keep > 0.25 ? `Dim the existing lighting to about ${Math.round(rig.keep * 100)} % and light the scene anew.` :
    "Replace the existing lighting completely.",
  );
  const order = [...lights].sort((a, b) => b.intensity - a.intensity);
  order.forEach((l, i) => {
    const role = i === 0 ? "Key light" : isBehind(l.azimuth) ? "Rim light" : l.intensity < order[0].intensity * 0.5 ? "Fill light" : "Second light";
    lines.push(describeLight(l, role));
  });
  if (rig.keep < 0.85) {
    const a = rig.ambient.intensity;
    lines.push(
      a < 0.12 ? "Hardly any ambient light: what the lights do not reach falls into deep, near-black shadow." :
      a < 0.35 ? `Low ambient fill, ${hueName(rig.ambient.sky)} from above: shadows are dark but readable.` :
      a < 0.6 ? `Moderate ambient fill, ${hueName(rig.ambient.sky)} from above and ${hueName(rig.ambient.ground)} from below: open shadows.` :
      `High, even ambient light, ${hueName(rig.ambient.sky)}: low contrast, soft shadows.`,
    );
  }
  if (rig.rim > 0.9 && lights.some((l) => isBehind(l.azimuth))) lines.push("The light from behind glows through hair and along the edges of the subject.");
  const grade = describeGrade(rig.grade);
  if (grade.length) lines.push(`Colour grade: ${grade.join(", ")}.`);
  return lines.join("\n");
}

/** A short label for a light in lists, by what it does in the rig. */
export function lightSummary(l: Light) {
  const a = wrapAzimuth(l.azimuth), m = Math.abs(a);
  const side = m < 18 ? "front" : m > 160 ? "back" : `${m < 65 ? "front" : m < 112 ? "side" : "back"} ${a < 0 ? "left" : "right"}`;
  return `${side} · ${l.kelvin !== null ? `${l.kelvin} K` : l.color}`;
}
