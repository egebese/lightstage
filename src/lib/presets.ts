// Looks. The Daylight, Night and Lamps groups are the relight harness's rigs (viewer/presets.js) as stills: the same
// lights, ambient and bounce, without what only a video pack can use (a sky of its own, the clip's lamps, lights that
// live). The Portrait group is the classic studio patterns.
//
// They are lit the way a set is: a key from three quarters, never square from the side; fill that keeps the far side at
// an eighth of the key or more (ambient + bounce); a light from behind to lift the subject off a dark background; warm
// against cool.

import { type Ambient, type Grade, type Light, type Rig, makeLight, neutralGrade, neutralRig } from "./rig";

type LightSpec = Omit<Light, "id" | "name" | "enabled" | "kelvin">;

const far = (azimuth: number, elevation: number, intensity: number, color: string, softness = 0.15, shadows = true): LightSpec =>
  ({ type: "distant", azimuth, elevation, distance: 3, intensity, color, softness, focus: 0.15, shadows });
const lamp = (azimuth: number, elevation: number, distance: number, intensity: number, color: string, softness = 0.3, focus = 0.15, shadows = true): LightSpec =>
  ({ type: "lamp", azimuth, elevation, distance, intensity, color, softness, focus, shadows });

export interface Preset {
  id: string;
  name: string;
  group: "Daylight" | "Night" | "Lamps" | "Portrait";
  /** Two colours for the swatch: the key and the shade. */
  swatch: [string, string];
  /** How bright the look means the subject to come out, times the photo as it is (actions.ts, applyPreset). */
  subject: number;
  keep?: number;
  bounce?: number;
  rim?: number;
  ambient: Ambient;
  lights: LightSpec[];
  grade?: Partial<Grade>;
}

export const PRESETS: Preset[] = [
  // ---- daylight
  { id: "golden", name: "Golden hour", group: "Daylight", subject: 0.95, swatch: ["#ffb066", "#5d6f9c"], bounce: 0.16, ambient: { intensity: 0.36, sky: "#9fb2dc", ground: "#8a6f55", groundLevel: 0.6 }, lights: [far(-62, 10, 1.6, "#ffb066", 0.28), far(128, 14, 0.45, "#ffc38a", 0.4, false)] },
  { id: "dawn", name: "Dawn", group: "Daylight", subject: 0.65, swatch: ["#ffc3a8", "#7a88b4"], bounce: 0.16, ambient: { intensity: 0.4, sky: "#a9bbe8", ground: "#8d7f86", groundLevel: 0.6 }, lights: [far(58, 8, 0.95, "#ffc3a8", 0.6)] },
  { id: "noon", name: "Midday", group: "Daylight", subject: 1.3, swatch: ["#fff3e2", "#8fa6d6"], bounce: 0.14, ambient: { intensity: 0.44, sky: "#c2d6ff", ground: "#c9b79a", groundLevel: 0.85 }, lights: [far(-28, 58, 1.4, "#fff3e2", 0.2)] },
  { id: "overcast", name: "Overcast", group: "Daylight", subject: 1.0, swatch: ["#eaf0f7", "#a9adb3"], ambient: { intensity: 0.78, sky: "#eaf0f7", ground: "#c9c9c4", groundLevel: 0.55 }, lights: [far(0, 78, 0.3, "#ffffff", 1)] },
  { id: "backlit", name: "Backlit", group: "Daylight", subject: 0.85, swatch: ["#ffdfb5", "#6b7896"], rim: 1.3, ambient: { intensity: 0.34, sky: "#b7c6e6", ground: "#9c8a78", groundLevel: 0.7 }, lights: [far(158, 18, 2.3, "#ffdfb5", 0.2), lamp(-25, 0, 4, 0.3, "#ffe9d2", 1, 0.02, false)] },
  // ---- dusk and night. Night is dark around the subject, not on it: the face keeps a key it can be read by, pale
  // rather than deep blue (deep blue on skin is grey mud), leaning to cyan rather than violet.
  { id: "bluehour", name: "Blue hour", group: "Night", subject: 0.65, swatch: ["#ffb27a", "#3f4f8a"], bounce: 0.16, ambient: { intensity: 0.4, sky: "#8fa3d8", ground: "#565f78", groundLevel: 0.55 }, lights: [lamp(48, 8, 2.6, 0.8, "#ffb27a", 0.65, 0.05), far(-110, 4, 0.3, "#ff9d7a", 0.6, false)] },
  { id: "moon", name: "Moonlight", group: "Night", subject: 0.42, swatch: ["#c8e0f2", "#1c2947"], rim: 0.9, bounce: 0.16, ambient: { intensity: 0.14, sky: "#93aecb", ground: "#525f70", groundLevel: 0.6 }, lights: [far(-48, 42, 0.9, "#c8e0f2", 0.3), far(135, 32, 0.55, "#a8cdea", 0.2, false), lamp(25, -8, 3, 0.2, "#ffcfa0", 0.9, 0.02, false)], grade: { saturation: -28 } },
  { id: "storm", name: "Storm", group: "Night", subject: 0.45, swatch: ["#e2eaff", "#262c3a"], bounce: 0.14, ambient: { intensity: 0.2, sky: "#97a9bf", ground: "#555d6a", groundLevel: 0.55 }, lights: [far(35, 52, 1.6, "#e2eaff", 0.08), far(-55, 38, 0.6, "#c0d4e4", 0.45), lamp(25, -8, 3, 0.16, "#ffcfa0", 0.9, 0.02, false)], grade: { saturation: -20, contrast: 12 } },
  // ---- lamps. Coloured lamps are as a camera balanced for them shows them, not as pure as the source is.
  { id: "studio", name: "Studio", group: "Lamps", subject: 1.6, swatch: ["#fff1e0", "#3b3f48"], bounce: 0.1, ambient: { intensity: 0.16, sky: "#ffffff", ground: "#ffffff", groundLevel: 0.6 }, lights: [lamp(-38, 30, 3, 1.5, "#fff1e0", 0.75), lamp(55, 10, 3.5, 0.45, "#e3ebff", 0.95, 0.05, false), lamp(155, 42, 3, 1.1, "#ffffff", 0.3, 0.3)] },
  { id: "noir", name: "Noir", group: "Lamps", subject: 1.5, swatch: ["#f2f2f2", "#101010"], bounce: 0.14, ambient: { intensity: 0.07, sky: "#c9d6f0", ground: "#8f97a8", groundLevel: 0.5 }, lights: [lamp(-56, 36, 2.8, 2.3, "#fff6ea", 0.12, 0.25), lamp(140, 28, 3, 1.2, "#dfe8ff", 0.2, 0.3)], grade: { saturation: -100, contrast: 14 } },
  { id: "neon", name: "Neon night", group: "Lamps", subject: 0.95, swatch: ["#ff5cb0", "#52dcff"], bounce: 0.18, ambient: { intensity: 0.12, sky: "#6a62b0", ground: "#3a345e", groundLevel: 0.6 }, lights: [lamp(-55, 14, 2.2, 1.6, "#ff5cb0", 0.6, 0.05), lamp(135, 22, 2.6, 0.8, "#52dcff", 0.8, 0.05), lamp(70, 6, 3, 0.45, "#5fd0ff", 0.9, 0.02, false)] },
  { id: "sign", name: "Red sign", group: "Lamps", subject: 0.6, swatch: ["#ff4f6a", "#2c3564"], bounce: 0.18, ambient: { intensity: 0.14, sky: "#6f7cba", ground: "#3a4060", groundLevel: 0.6 }, lights: [lamp(-70, 20, 2.0, 1.7, "#ff4f6a", 0.7, 0.02), far(55, 38, 0.45, "#8fb4e8", 0.5, false)] },
  { id: "fire", name: "Fireplace", group: "Lamps", subject: 0.9, swatch: ["#ffa85a", "#1c1a22"], bounce: 0.2, ambient: { intensity: 0.09, sky: "#5a5f78", ground: "#2c2a30", groundLevel: 0.7 }, lights: [lamp(-35, -6, 1.6, 1.7, "#ffa85a", 0.7, 0.02), far(120, 35, 0.26, "#8fa6e0", 0.5, false)] },
  { id: "candle", name: "Candlelight", group: "Lamps", subject: 0.85, swatch: ["#ffb66c", "#100c0b"], bounce: 0.2, ambient: { intensity: 0.07, sky: "#5a5f78", ground: "#2c2a30", groundLevel: 0.7 }, lights: [lamp(25, -8, 1.1, 1.5, "#ffb66c", 0.35, 0.02), far(-120, 30, 0.2, "#8fa6e0", 0.5, false)] },
  { id: "tv", name: "Screen glow", group: "Lamps", subject: 0.8, swatch: ["#b9cdf5", "#0d1322"], bounce: 0.15, ambient: { intensity: 0.06, sky: "#6d789e", ground: "#383e54", groundLevel: 0.6 }, lights: [lamp(-12, -5, 1.5, 1.25, "#b9cdf5", 0.95, 0.02)] },
  { id: "police", name: "Red and blue", group: "Lamps", subject: 0.5, swatch: ["#ff2a2a", "#2a4bff"], bounce: 0.16, ambient: { intensity: 0.16, sky: "#7f8bb8", ground: "#444a62", groundLevel: 0.6 }, lights: [lamp(-58, 10, 3.2, 1.45, "#ff2a2a", 0.5, 0.02), lamp(52, 10, 3.2, 1.45, "#2a4bff", 0.5, 0.02), far(25, 48, 0.65, "#c2d2e6", 0.5)] },
  // ---- portrait patterns, named for the shadow the key leaves on a face
  { id: "rembrandt", name: "Rembrandt", group: "Portrait", subject: 1.2, swatch: ["#ffe9d0", "#2a2622"], bounce: 0.08, ambient: { intensity: 0.1, sky: "#d8dcea", ground: "#8a8078", groundLevel: 0.5 }, lights: [lamp(-48, 42, 2.4, 1.8, "#ffeedd", 0.4, 0.2)] },
  { id: "loop", name: "Loop", group: "Portrait", subject: 1.25, swatch: ["#fff2e6", "#4a4744"], bounce: 0.14, ambient: { intensity: 0.22, sky: "#e6e9f2", ground: "#a59c92", groundLevel: 0.6 }, lights: [lamp(-30, 32, 2.6, 1.5, "#fff2e6", 0.6, 0.1), lamp(40, 5, 3.5, 0.35, "#eef2ff", 1, 0.02, false)] },
  { id: "butterfly", name: "Butterfly", group: "Portrait", subject: 1.3, swatch: ["#fff6ee", "#55504c"], bounce: 0.18, ambient: { intensity: 0.2, sky: "#ffffff", ground: "#c9c2b8", groundLevel: 0.8 }, lights: [lamp(0, 52, 2.2, 1.7, "#fff6ee", 0.5, 0.15), lamp(0, -30, 2.5, 0.4, "#ffffff", 1, 0.02, false)] },
  { id: "split", name: "Split", group: "Portrait", subject: 1.1, swatch: ["#fff4e8", "#0c0c0c"], bounce: 0.04, ambient: { intensity: 0.05, sky: "#c9d0e0", ground: "#6a6560", groundLevel: 0.5 }, lights: [lamp(-88, 8, 2.4, 2.0, "#fff4e8", 0.25, 0.2)] },
  { id: "clamshell", name: "Clamshell", group: "Portrait", subject: 1.4, swatch: ["#ffffff", "#8a8784"], bounce: 0.2, ambient: { intensity: 0.3, sky: "#ffffff", ground: "#ffffff", groundLevel: 0.9 }, lights: [lamp(0, 38, 2.4, 1.4, "#fffaf4", 0.9, 0.05), lamp(0, -35, 2.2, 0.8, "#ffffff", 1, 0.02, false)] },
  { id: "rimlit", name: "Rim only", group: "Portrait", subject: 0.5, swatch: ["#dfe8ff", "#050506"], rim: 1.6, bounce: 0.04, ambient: { intensity: 0.05, sky: "#aab4d0", ground: "#50505a", groundLevel: 0.5 }, lights: [lamp(-140, 30, 2.8, 2.2, "#e6eeff", 0.2, 0.3), lamp(140, 30, 2.8, 2.2, "#e6eeff", 0.2, 0.3)] },
  { id: "teal_orange", name: "Teal and orange", group: "Portrait", subject: 1.0, swatch: ["#ffb070", "#2fb5c4"], bounce: 0.12, rim: 1.1, ambient: { intensity: 0.12, sky: "#5fa8b8", ground: "#33525c", groundLevel: 0.6 }, lights: [lamp(-42, 28, 2.5, 1.6, "#ffb070", 0.5, 0.1), lamp(138, 24, 2.8, 1.3, "#3fd0e0", 0.35, 0.2)] },
];

export const PRESET_GROUPS = ["Portrait", "Daylight", "Night", "Lamps"] as const;

/** A preset as a rig of its own. The grade the photo already has stays, under whatever the look sets. */
export function presetRig(p: Preset, current: Grade): Rig {
  const base = neutralRig();
  const order = p.lights.map((l, i) => ({ l, i })).sort((a, b) => b.l.intensity - a.l.intensity);
  const names = new Map(order.map(({ i, l }, rank) => [i, rank === 0 ? "Key" : Math.abs(l.azimuth) > 90 ? "Rim" : rank === 1 ? "Fill" : "Accent"]));
  return {
    look: p.name,
    keep: p.keep ?? 0,
    ambient: { ...p.ambient },
    bounce: p.bounce ?? base.bounce,
    rim: p.rim ?? base.rim,
    relief: 1,
    lights: p.lights.map((l, i) => makeLight(l.type, { ...l, kelvin: null, name: names.get(i)! })),
    grade: { ...current, ...neutralLookGrade(), ...p.grade },
  };
}

// What a look owns of the grade: the fields any preset sets. Picking a look resets them, so the last look's black and
// white does not stay under the next one.
function neutralLookGrade(): Partial<Grade> {
  const n = neutralGrade();
  return { saturation: n.saturation, contrast: n.contrast, exposure: n.exposure };
}
