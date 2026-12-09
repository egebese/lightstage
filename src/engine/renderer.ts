import { type Rig, MAX_LIGHTS, hexToRgb, lightDir, wheelRgb } from "../lib/rig";
import type { Geometry } from "./geometry";
import { BLUR_FRAG, COMPOSITE_FRAG, SHADOW_FRAG, VERT } from "./shaders";

export type ViewMode = "lit" | "original" | "lighting" | "normals" | "depth";

export interface Frame {
  rig: Rig;
  view: ViewMode;
  /** Left of this share of the width the photo is shown as it is (0 = none of it). */
  split: number;
  /** How much farther the far end of the depth map is than the near end, as a power of e. */
  range: number;
}

export interface Histogram {
  r: Uint32Array;
  g: Uint32Array;
  b: Uint32Array;
}

const MODES: Record<ViewMode, number> = { lit: 0, original: 1, lighting: 2, normals: 3, depth: 4 };
const MEASURE = 5;
const TAN_HALF_FOV = Math.tan((19 * Math.PI) / 180);   // a 38 degree lens, top to bottom: a short portrait lens
const SHADOW_SIDE = 960, PROBE = 160, MEASURE_SIDE = 48, MAX_SIDE = 4096;
const LUMA = [0.2126, 0.7152, 0.0722];

class Program {
  readonly id: WebGLProgram;
  private readonly at = new Map<string, WebGLUniformLocation | null>();
  constructor(private readonly gl: WebGL2RenderingContext, frag: string) {
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`Shader: ${gl.getShaderInfoLog(s)}`);
      return s;
    };
    this.id = gl.createProgram()!;
    gl.attachShader(this.id, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(this.id, compile(gl.FRAGMENT_SHADER, frag));
    gl.bindAttribLocation(this.id, 0, "a");
    gl.linkProgram(this.id);
    if (!gl.getProgramParameter(this.id, gl.LINK_STATUS)) throw new Error(`Program: ${gl.getProgramInfoLog(this.id)}`);
  }
  u(name: string) {
    let l = this.at.get(name);
    if (l === undefined) this.at.set(name, (l = this.gl.getUniformLocation(this.id, name)));
    return l;
  }
}

interface LightUniforms {
  count: number;
  dir: Float32Array;
  pos: Float32Array;
  col: Float32Array;
  par: Float32Array;
  /** Whether any of them casts a shadow. */
  shadows: boolean;
}

interface Target {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
}

export class Renderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly shadow: Program;
  private readonly blur: Program;
  private readonly composite: Program;
  private readonly tSrc: WebGLTexture;
  private readonly tNormal: WebGLTexture;
  private readonly tDepth: WebGLTexture;
  private shadowA: Target | null = null;
  private shadowB: Target | null = null;
  private readonly probe: Target;
  private geometry: Geometry | null = null;
  private last: Frame | null = null;
  srcW = 0;
  srcH = 0;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("This browser has no WebGL2.");
    this.gl = gl;
    this.shadow = new Program(gl, SHADOW_FRAG);
    this.blur = new Program(gl, BLUR_FRAG);
    this.composite = new Program(gl, COMPOSITE_FRAG);
    gl.bindVertexArray(gl.createVertexArray());
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.tSrc = this.texture(gl.LINEAR);
    this.tNormal = this.texture(gl.LINEAR);
    this.tDepth = this.texture(gl.LINEAR);
    this.probe = this.target(PROBE, PROBE);
    this.setGeometry(null);
  }

  private texture(filter: number) {
    const gl = this.gl, t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  private target(w: number, h: number): Target {
    const gl = this.gl, tex = this.texture(gl.LINEAR), fbo = gl.createFramebuffer()!;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex, w, h };
  }

  private free(t: Target | null) {
    if (!t) return;
    this.gl.deleteFramebuffer(t.fbo);
    this.gl.deleteTexture(t.tex);
  }

  /** The photo, or its layers put together. Larger than the GPU takes, it is drawn down first. */
  setSource(img: HTMLImageElement | HTMLCanvasElement) {
    const gl = this.gl, limit = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) as number, MAX_SIDE);
    const w = img instanceof HTMLImageElement ? img.naturalWidth : img.width, h = img instanceof HTMLImageElement ? img.naturalHeight : img.height;
    const s = Math.min(1, limit / Math.max(w, h));
    this.srcW = Math.round(w * s);
    this.srcH = Math.round(h * s);
    let source: TexImageSource = img;
    if (s < 1) {
      const c = document.createElement("canvas");
      c.width = this.srcW; c.height = this.srcH;
      c.getContext("2d")!.drawImage(img, 0, 0, this.srcW, this.srcH);
      source = c;
    }
    gl.bindTexture(gl.TEXTURE_2D, this.tSrc);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  }

  /** The maps the photo is lit by; null (or a map missing) lights it as a flat card at the working distance. */
  setGeometry(g: Geometry | null) {
    const gl = this.gl;
    this.geometry = g;
    gl.bindTexture(gl.TEXTURE_2D, this.tNormal);
    if (g?.normals) {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, g.normals);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 255, 255]));
    }
    gl.bindTexture(gl.TEXTURE_2D, this.tDepth);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    if (g?.depth) {
      // rows bottom first, as the textures of the pictures are
      const { dw, dh, depth } = g, rows = new Float32Array(dw * dh);
      for (let y = 0; y < dh; y++) rows.set(depth.subarray(y * dw, (y + 1) * dw), (dh - 1 - y) * dw);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, dw, dh, 0, gl.RED, gl.FLOAT, rows);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, 1, 1, 0, gl.RED, gl.FLOAT, new Float32Array([0.3]));
    }
  }

  get hasNormals() { return !!this.geometry?.normals; }
  get hasDepth() { return !!this.geometry?.depth; }

  resize(w: number, h: number) {
    if (this.canvas.width === w && this.canvas.height === h) return;
    this.canvas.width = w;
    this.canvas.height = h;
  }

  private lights(rig: Rig): LightUniforms {
    const on = rig.lights.filter((l) => l.enabled && l.intensity > 0).slice(0, MAX_LIGHTS);
    const dir = new Float32Array(MAX_LIGHTS * 3), pos = new Float32Array(MAX_LIGHTS * 3), col = new Float32Array(MAX_LIGHTS * 3), par = new Float32Array(MAX_LIGHTS * 4);
    on.forEach((l, i) => {
      const d = lightDir(l.azimuth, l.elevation), c = hexToRgb(l.color);
      dir.set(d, i * 3);
      pos.set([d[0] * l.distance, d[1] * l.distance, d[2] * l.distance - 1], i * 3);
      col.set(c.map((v) => Math.pow(v, 2.2) * l.intensity), i * 3);
      par.set([l.type === "lamp" ? 1 : 0, l.softness, l.focus, l.shadows ? 1 : 0], i * 4);
    });
    return { count: on.length, dir, pos, col, par, shadows: on.some((l) => l.shadows) };
  }

  private common(p: Program, f: Frame, L: LightUniforms) {
    const gl = this.gl, g = this.geometry;
    gl.useProgram(p.id);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tSrc); gl.uniform1i(p.u("tSrc"), 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.tNormal); gl.uniform1i(p.u("tNormal"), 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.tDepth); gl.uniform1i(p.u("tDepth"), 2);
    gl.uniform2f(p.u("uTan"), (TAN_HALF_FOV * this.srcW) / Math.max(this.srcH, 1), TAN_HALF_FOV);
    gl.uniform2f(p.u("uFlip"), g?.flipX ? -1 : 1, g?.flipY ? -1 : 1);
    gl.uniform1f(p.u("uRange"), g?.depth ? f.range : 0);
    gl.uniform1f(p.u("uFocus"), g?.focus ?? 0.3);
    gl.uniform1f(p.u("uRelief"), g?.normals ? f.rig.relief : 0);
    gl.uniform1f(p.u("uHasDepth"), g?.depth ? 1 : 0);
    gl.uniform1i(p.u("uCount"), L.count);
    gl.uniform3fv(p.u("uLDir"), L.dir);
    gl.uniform3fv(p.u("uLPos"), L.pos);
    gl.uniform3fv(p.u("uLCol"), L.col);
    gl.uniform4fv(p.u("uLPar"), L.par);
  }

  private pass(to: Target | null, w: number, h: number) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, to?.fbo ?? null);
    gl.viewport(0, 0, w, h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** The shadows of the frame's lights, blurred, in shadowA. False when the frame has none to cast. */
  private shadows(f: Frame, L: LightUniforms, outW: number, outH: number) {
    if (!this.geometry?.depth || !L.shadows) return false;
    const gl = this.gl, s = Math.min(0.5, SHADOW_SIDE / Math.max(outW, outH));
    const w = Math.max(2, Math.round(outW * s)), h = Math.max(2, Math.round(outH * s));
    if (this.shadowA?.w !== w || this.shadowA.h !== h) {
      this.free(this.shadowA); this.free(this.shadowB);
      this.shadowA = this.target(w, h);
      this.shadowB = this.target(w, h);
    }
    const A = this.shadowA!, B = this.shadowB!;
    this.common(this.shadow, f, L);
    this.pass(A, w, h);
    this.common(this.blur, f, L);
    gl.uniform1i(this.blur.u("tShadow"), 3);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, A.tex);
    gl.uniform2f(this.blur.u("uStep"), 1 / w, 0);
    this.pass(B, w, h);
    gl.bindTexture(gl.TEXTURE_2D, B.tex);
    gl.uniform2f(this.blur.u("uStep"), 0, 1 / h);
    this.pass(A, w, h);
    return true;
  }

  private draw(f: Frame, mode: number, to: Target | null, w: number, h: number) {
    const gl = this.gl, p = this.composite, { rig } = f, g = rig.grade, L = this.lights(rig);
    const lit = mode === 0 || mode === 2 || mode === MEASURE;
    const shadowed = lit && this.shadows(f, L, w, h);
    this.common(p, f, L);
    gl.uniform1i(p.u("tShadow"), 3);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowA?.tex ?? null);
    gl.uniform1f(p.u("uShadowed"), shadowed ? 1 : 0);
    gl.uniform1i(p.u("uMode"), mode);
    gl.uniform1f(p.u("uSplit"), mode === MEASURE ? 0 : f.split);
    gl.uniform1f(p.u("uKeep"), rig.keep);
    gl.uniform1f(p.u("uAmbient"), (1 - rig.keep) * rig.ambient.intensity);
    gl.uniform3fv(p.u("uSky"), hexToRgb(rig.ambient.sky).map((v) => Math.pow(v, 2.2)));
    gl.uniform3fv(p.u("uGround"), hexToRgb(rig.ambient.ground).map((v) => Math.pow(v, 2.2) * rig.ambient.groundLevel));
    gl.uniform1f(p.u("uBounce"), rig.bounce);
    gl.uniform1f(p.u("uRim"), rig.rim);
    gl.uniform1f(p.u("uExposure"), Math.pow(2, g.exposure));
    gl.uniform1f(p.u("uAspect"), this.srcW / Math.max(this.srcH, 1));
    // white balance along blue-amber and green-magenta, the luma of a grey kept where it was (the harness's grade.js)
    const wb = [1 + 0.35 * (g.temperature / 100), 1 - 0.25 * (g.tint / 100), 1 - 0.35 * (g.temperature / 100)];
    const wy = wb[0] * LUMA[0] + wb[1] * LUMA[1] + wb[2] * LUMA[2];
    gl.uniform3fv(p.u("uWB"), wb.map((v) => v / wy));
    gl.uniform3fv(p.u("uLift"), wheelRgb("lift", g.lift));
    gl.uniform3fv(p.u("uGamma"), wheelRgb("gamma", g.gamma).map((v) => Math.max(v, 0.05)));
    gl.uniform3fv(p.u("uGain"), wheelRgb("gain", g.gain));
    const wheels = [g.lift, g.gamma, g.gain].some((k) => k.x || k.y || k.m);
    const on = wheels || [g.temperature, g.tint, g.contrast, g.highlights, g.shadows, g.vibrance, g.saturation, g.vignette].some((v) => v !== 0);
    gl.uniform4f(p.u("uTone"), 1 + (g.contrast / 100) * 0.6, g.highlights / 100, g.shadows / 100, on ? 1 : 0);
    gl.uniform2f(p.u("uColour"), g.vibrance / 100, 1 + g.saturation / 100);
    gl.uniform1f(p.u("uVignette"), (g.vignette / 100) * 0.85);
    this.pass(to, w, h);
  }

  render(f: Frame) {
    this.last = f;
    if (!this.srcW) return;
    this.draw(f, MODES[f.view], null, this.canvas.width, this.canvas.height);
  }

  private read(w: number, h: number) {
    const gl = this.gl, px = new Uint8Array(w * h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.probe.fbo);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return px;
  }

  /** The histogram of the picture as the frame shows it. */
  histogram(f: Frame): Histogram | null {
    if (!this.srcW) return null;
    this.draw({ ...f, split: 0 }, MODES[f.view], this.probe, PROBE, PROBE);
    const px = this.read(PROBE, PROBE), h = { r: new Uint32Array(256), g: new Uint32Array(256), b: new Uint32Array(256) };
    for (let i = 0; i < px.length; i += 4) { h.r[px[i]]++; h.g[px[i + 1]]++; h.b[px[i + 2]]++; }
    return h;
  }

  /**
   * How bright the rig leaves the subject, times the photo as it is: the luminance of the lit picture over the
   * source's, weighted towards the middle of the frame and to what stands at the working distance.
   */
  subjectGain(rig: Rig, range: number): number {
    if (!this.srcW) return 1;
    const n = MEASURE_SIDE, g = this.geometry;
    this.draw({ rig, view: "lit", split: 0, range }, MEASURE, this.probe, n, n);
    const px = this.read(n, n);
    let lit = 0, src = 0;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const u = (x + 0.5) / n - 0.5, v = (y + 0.5) / n - 0.5, i = (y * n + x) * 4;
        let w = Math.exp(-(u * u + v * v) / 0.18);
        if (g?.depth) {
          const t = g.depth[Math.min(g.dh - 1, Math.floor((0.5 - v) * g.dh)) * g.dw + Math.min(g.dw - 1, Math.floor((u + 0.5) * g.dw))];
          const z = Math.exp(range * (t - g.focus)) - 1;
          w *= Math.exp(-(z * z) / 0.2);
        }
        lit += w * (px[i] / 255) ** 2 * 4;
        src += w * (px[i + 1] / 255) ** 2;
      }
    }
    return src > 1e-6 ? lit / src : 1;
  }

  /** The lit picture at the photo's own size, as a PNG. */
  async toBlob(f: Frame): Promise<Blob> {
    const { canvas } = this, w = canvas.width, h = canvas.height, last = this.last;
    canvas.width = this.srcW;
    canvas.height = this.srcH;
    this.draw({ ...f, split: 0 }, MODES.lit, null, this.srcW, this.srcH);
    const encoded = Promise.withResolvers<Blob | null>();
    canvas.toBlob(encoded.resolve, "image/png");
    const blob = await encoded.promise;
    canvas.width = w;
    canvas.height = h;
    if (last) this.render(last);
    if (!blob) throw new Error("The browser could not encode the picture.");
    return blob;
  }
}
