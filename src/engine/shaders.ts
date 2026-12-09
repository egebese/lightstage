// The preview's shaders. The photo is lit in screen space from its normal and depth maps and the result is applied
// to the photo as a gain: the colour on screen is always the photo's own pixel times light, nothing is synthesised.
//
//   shadow     one soft shadow value per light, marched through the depth map with per-pixel jitter   (half size)
//   blur x2    depth-aware blur of the shadow values: the jitter becomes a penumbra, not grain
//   composite  light of the rig on the full-resolution normals, times shadow, applied, tone-mapped, graded
//
// Camera space: +x right, +y up, +z towards the camera, the camera at the origin. Distances are in working distances:
// the focus point (what the lights orbit) is at (0, 0, -1).

import { MAX_LIGHTS } from "../lib/rig";


export const VERT = `#version 300 es
in vec2 a; out vec2 vUv;
void main(){ vUv = a * 0.5 + 0.5; gl_Position = vec4(a, 0., 1.); }`;

const COMMON = `#version 300 es
precision highp float; precision highp int;
in vec2 vUv; out vec4 o;
uniform sampler2D tSrc, tNormal, tDepth;
uniform vec2 uTan, uFlip;                 // tangent of half the field of view; the normal map's signs
uniform float uRange, uFocus, uRelief, uHasDepth;
uniform int uCount;
uniform vec3 uLDir[${MAX_LIGHTS}], uLPos[${MAX_LIGHTS}], uLCol[${MAX_LIGHTS}];
uniform vec4 uLPar[${MAX_LIGHTS}];        // lamp?, softness, focus, shadows?
const vec3 FOCUS = vec3(0., 0., -1.);
float luma(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float viewZ(vec2 uv){ return exp(uRange * (texture(tDepth, uv).r - uFocus)); }
vec3 viewPos(vec2 uv){ float z = viewZ(uv); return vec3((uv * 2. - 1.) * uTan * z, -z); }
vec3 normalAt(vec2 uv){
  vec3 n = texture(tNormal, uv).rgb * 2. - 1.;
  n.xy *= uFlip;
  return normalize(mix(vec3(0., 0., 1.), n, uRelief) + vec3(0., 0., 1e-4));
}
// A light as a surface point sees it: the direction to it, what its distance and its beam leave of it, and how far
// away it is.
vec3 toLight(int i, vec3 P, out float att, out float reach){
  att = 1.; reach = 1e3;
  if (uLPar[i].x < 0.5) return uLDir[i];
  vec3 d = uLPos[i] - P, own = uLPos[i] - FOCUS;
  float r2 = dot(d, d), size = 0.15 + 0.6 * uLPar[i].y;
  // as bright as it is told at the focus point, falling off with the square of the distance from there; its size
  // flattens the light on what stands right next to it
  att = min((dot(own, own) + size * size) / (r2 + size * size), 8.);
  vec3 L = d * inversesqrt(r2);
  if (uLPar[i].z > 0.03) {
    float outer = radians(mix(75., 10., uLPar[i].z));
    att *= smoothstep(cos(outer), cos(outer * 0.6), dot(-L, normalize(-own)));
  }
  reach = sqrt(r2);
  return L;
}`;

export const SHADOW_FRAG = `${COMMON}
// interleaved gradient noise (Jimenez): even over a pixel's neighbours, which is what the blur after it needs
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float shadow(vec3 P, vec3 N, vec3 L, float reach, float soft, vec2 px){
  // a wider source: each pixel looks at another point of it
  vec3 t = normalize(cross(L, abs(L.y) < 0.9 ? vec3(0., 1., 0.) : vec3(1., 0., 0.))), b = cross(L, t);
  float a = 6.2831853 * ign(px + 17.3), r = (0.03 + 0.22 * soft) * sqrt(ign(px + 71.7));
  vec3 d = normalize(L + (t * cos(a) + b * sin(a)) * r);
  float z0 = -P.z, n = ign(px), len = min(reach, 1.5 * z0);
  vec3 S = P + N * 0.012 * z0;
  const int STEPS = 22;
  for (int i = 0; i < STEPS; i++) {
    float u = (float(i) + n) / float(STEPS);
    vec3 Q = S + d * len * u * u;                   // short steps first: contact shadows are the ones seen
    if (Q.z > -0.05) break;
    vec2 uv = Q.xy / (-Q.z * uTan) * 0.5 + 0.5;
    if (uv.x < 0. || uv.x > 1. || uv.y < 0. || uv.y > 1.) break;
    float behind = -Q.z - viewZ(uv);                // how far behind the surface drawn there the ray is
    if (behind > 0.012 * z0 && behind < 0.3 * z0 * (0.4 + u)) return 0.;
  }
  return 1.;
}
void main(){
  vec3 P = viewPos(vUv), N = normalAt(vUv);
  vec4 s = vec4(1.);
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    if (i >= uCount || uLPar[i].w < 0.5) continue;
    float att, reach; vec3 L = toLight(i, P, att, reach);
    s[i] = shadow(P, N, L, reach, uLPar[i].y, gl_FragCoord.xy + float(i) * 37.);
  }
  o = s;
}`;

export const BLUR_FRAG = `${COMMON}
uniform sampler2D tShadow; uniform vec2 uStep;
void main(){
  float z = viewZ(vUv);
  vec4 acc = texture(tShadow, vUv) * 0.2; float ws = 0.2;
  for (int i = 1; i <= 4; i++) {
    for (int s = -1; s <= 1; s += 2) {
      vec2 uv = vUv + uStep * float(i * s);
      float w = exp(-float(i * i) / 8.) * 0.2 * exp(-abs(viewZ(uv) - z) / (0.03 * z));
      acc += texture(tShadow, uv) * w; ws += w;
    }
  }
  o = acc / ws;
}`;

// uMode: 0 the lit photo · 1 the photo as it is · 2 the light alone, on grey · 3 normals · 4 depth ·
//        5 for measuring: the lit and the source luminance of each pixel, square-rooted
export const COMPOSITE_FRAG = `${COMMON}
uniform sampler2D tShadow;
uniform int uMode;
uniform float uSplit, uKeep, uAmbient, uBounce, uRim, uExposure, uVignette, uAspect, uShadowed;
uniform vec3 uSky, uGround, uWB, uLift, uGamma, uGain;
uniform vec4 uTone;                        // contrast, highlights, shadows, on (0 = neutral grade)
uniform vec2 uColour;                      // vibrance, saturation

vec3 lightAt(vec2 uv){
  vec3 P = viewPos(uv), N = normalAt(uv);
  vec4 sh = uShadowed > 0.5 ? texture(tShadow, uv) : vec4(1.);
  vec3 E = uAmbient * mix(uGround, uSky, 0.5 + 0.5 * N.y);
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    if (i >= uCount) break;
    float att, reach; vec3 L = toLight(i, P, att, reach), c = uLCol[i] * att;
    float w = uLPar[i].y * 0.6, facing = dot(N, L);
    E += c * clamp((facing + w) / (1. + w), 0., 1.) * sh[i];
    // what the light reaches comes back from the room onto the sides it does not
    E += c * uBounce * (0.5 - 0.5 * facing) * 0.6;
    // light from behind glows along the edges turned towards it
    vec2 e = N.xy / max(length(N.xy), 1e-3), l = L.xy / max(length(L.xy), 1e-3);
    E += c * uRim * clamp(-L.z, 0., 1.) * pow(1. - max(N.z, 0.), 3.) * (0.35 + 0.65 * max(dot(e, l), 0.)) * mix(1., sh[i], 0.5);
  }
  return uKeep + E;
}

vec3 grade(vec3 c, vec2 uv){
  if (uTone.w < 0.5) return c;
  vec3 x = c * uWB;
  x = uGain * (x + uLift * (1. - x));
  x = pow(max(x, 0.), 1. / uGamma);
  float y = luma(x);
  x *= 1. + uTone.z * 0.9 * (1. - smoothstep(0., 0.45, y));                 // shadows
  x += uTone.y * 0.3 * smoothstep(0.45, 1., y) * (uTone.y < 0. ? x : 1. - x) * 2.;   // highlights
  x = 0.435 + (x - 0.435) * uTone.x;
  y = luma(x);
  float chroma = max(max(x.r, x.g), x.b) - min(min(x.r, x.g), x.b);
  x = y + (x - y) * (1. + uColour.x * (1. - clamp(chroma * 1.6, 0., 1.)));  // vibrance: the muted colours first
  x = y + (x - y) * uColour.y;
  vec2 q = (uv - 0.5) * vec2(uAspect, 1.) / length(vec2(uAspect, 1.) * 0.5);
  x *= 1. + uVignette * smoothstep(0.25, 1., dot(q, q));
  return clamp(x, 0., 1.);
}

void main(){
  vec3 src = texture(tSrc, vUv).rgb;
  if (uMode == 1 || vUv.x < uSplit) { o = vec4(src, 1.); return; }
  if (uMode == 3) { o = vec4(normalAt(vUv) * 0.5 + 0.5, 1.); return; }
  if (uMode == 4) { o = vec4(vec3(1. - texture(tDepth, vUv).r), 1.); return; }
  vec3 base = uMode == 2 ? vec3(0.35) : pow(src, vec3(2.2)), lit = base * lightAt(vUv);
  if (uMode == 5) { o = vec4(sqrt(min(luma(lit), 4.) / 4.), sqrt(luma(base)), 0., 1.); return; }
  vec3 c = lit * uExposure;
  // Identity up to the knee, then a soft shoulder to 1. The knee is 0.8, or the source's own level where that is
  // brighter: an unchanged light gives back the photo exactly, its highlights included.
  vec3 k = clamp(max(vec3(0.8), base), 0., 0.999);
  c = min(c, k) + (1. - k) * (1. - exp(-max(c - k, 0.) / (1. - k)));
  c = pow(c, vec3(1. / 2.2));
  o = vec4(uMode == 0 ? grade(c, vUv) : c, 1.);
}`;
