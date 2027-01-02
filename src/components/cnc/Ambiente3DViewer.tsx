// @ts-nocheck -- geometria portada do Sofistkato 3D com índices fixos (vértices 0..7, eixos 0..2)
import { useEffect, useMemo, useRef } from "react";
import type { Promob3DPart, SceneTexture } from "@/lib/cnc/promob-3d";
import { triangulateWithHoles } from "@/lib/cnc/panel-shape";
import { triangulatePolygon } from "@/lib/cnc/promob-3d";
import { safeSceneTexture, MAX_SCENE_TEXTURES, MAX_SCENE_TEXTURE_CHARS, NEUTRAL_CALIBRATION, hexRgb, type SceneMaterialCalibration } from "@/lib/cnc/scene-appearance";
import { materialKey } from "@/lib/cnc/material-textures";
import { panelContactLines } from "@/lib/cnc/panel-contact-lines";
import { PROMOB_PREVIEW_LAYERS, type PreviewVector, type PromobPreviewFeature } from "@/lib/cnc/promob-preview-features";
import { sharedLinkFaceGrainUvAxes, sharedLinkGrainUvSwap } from "./shared-link-grain";

export type ColorMode = "material" | "piece";

interface Props {
  parts: Promob3DPart[];
  textures?: Record<string, SceneTexture> | undefined;
  /** Calibração visual por materialKey(nome). */
  calibrations?: Record<string, SceneMaterialCalibration> | undefined;
  /** Nomes dos materiais (para a fita). */
  materialNames?: Record<string, string> | undefined;
  selected: number;
  hidden: Set<number>;
  activeModule: string;
  /** Contornos mais nítidos somente na montagem por link compartilhado. */
  sharedLinkContours?: boolean;
  /** Usa os eixos locais de TODAS as peças com veio, somente no link. */
  sharedLinkGrainOrientation?: boolean;
  /** Modo de destaque da etiqueta no link compartilhado. */
  dimOtherModules?: boolean;
  pulseSelected?: boolean;
  explode: number; // 0..1
  xray: boolean;
  /** Sombras projetadas (apenas desktop). */
  shadows?: boolean;
  colorMode: ColorMode;
  resetKey: number;
  /** muda para centralizar a câmera na peça selecionada */
  focusKey?: number;
  previewFeatures?: readonly PromobPreviewFeature[];
  dimensionWitnesses?: [PreviewVector, PreviewVector];
  previewFocus?: { key: number; feature: PromobPreviewFeature } | null;
  /** comando externo para aproximar, afastar ou reenquadrar */
  viewAction?: { key: number; type: "zoom-in" | "zoom-out" | "fit" };
  onSelect: (index: number) => void;
}

// faces da caixa: índice do vértice = xi*4 + yi*2 + zi
const FACES = [
  [0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3],
];
const EDGES = [[0, 1], [1, 3], [3, 2], [2, 0], [4, 5], [5, 7], [7, 6], [6, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
const XRAY_PANEL_EDGE = [0.1, 0.28, 0.42];
const XRAY_WALL_EDGE = [0.26, 0.35, 0.43];

function appendEdge(lines: number[], a: number[], b: number[], color: number[], alpha: number) {
  for (const p of [a, b]) lines.push(...p, 0, 0, 1, ...color, alpha, 0, 0);
}

function appendPrismEdges(lines: number[], bottom: number[][], top: number[][], color: number[], alpha: number) {
  for (let i = 0; i < bottom.length; i++) {
    const next = (i + 1) % bottom.length;
    appendEdge(lines, bottom[i], bottom[next], color, alpha);
    appendEdge(lines, top[i], top[next], color, alpha);
    appendEdge(lines, bottom[i], top[i], color, alpha);
  }
}

const LIGHT_DIR = (() => { const v = [0.4, -0.6, 0.8], l = Math.hypot(...v); return v.map((x) => x / l); })();
const PREC = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;
const VS = `${PREC}attribute vec3 p;attribute vec3 n;attribute vec4 c;attribute vec2 uv;uniform mat4 m;uniform mat4 lm;uniform float flat_;varying vec4 col;varying vec2 texUV;varying float light;varying vec4 lp;varying float ndl;
void main(){gl_Position=m*vec4(p,1.0);vec3 L=normalize(vec3(0.4,-0.6,0.8));float d=dot(normalize(n),L);ndl=abs(d);light=flat_>0.5?1.0:0.78+0.22*abs(d);col=c;texUV=uv;lp=lm*vec4(p,1.0);}`;
const FS = `${PREC}varying vec4 col;varying vec2 texUV;varying float light;varying vec4 lp;varying float ndl;uniform sampler2D image;uniform sampler2D shadowMap;uniform float shadowOn;uniform float textured;uniform float flat_;uniform vec4 adj;uniform vec3 tint;uniform vec2 uvT;
float unpack(vec4 c){return dot(c,vec4(1.0,1.0/255.0,1.0/65025.0,1.0/16581375.0));}
float shadowAt(){vec3 s=lp.xyz/lp.w*0.5+0.5;if(s.x<0.0||s.x>1.0||s.y<0.0||s.y>1.0||s.z>1.0)return 0.0;
float bias=0.0006+0.0025*(1.0-ndl);float sum=0.0;float px=1.0/2048.0;
for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){sum+=(s.z-bias>unpack(texture2D(shadowMap,s.xy+vec2(float(i),float(j))*px*1.5)))?1.0:0.0;}
return sum/9.0;}
void main(){vec2 t=(uvT.y>0.5?texUV.yx:texUV)/uvT.x;vec3 base=textured>0.5?mix(col.rgb,texture2D(image,fract(t)).rgb,adj.w):col.rgb;
if(flat_<0.5){base=((base-0.5)*adj.y+0.5)*adj.x;float l=dot(base,vec3(0.2126,0.7152,0.0722));base=clamp(mix(vec3(l),base,adj.z)*tint,0.0,1.0);}
float lit=light;if(shadowOn>0.5&&flat_<0.5)lit*=1.0-0.38*shadowAt();
vec3 shaded=pow(pow(base,vec3(2.2))*lit,vec3(1.0/2.2));gl_FragColor=vec4(flat_>0.5?base:shaded,col.a);}`;
const DEPTH_VS = `${PREC}attribute vec3 p;uniform mat4 m;void main(){gl_Position=m*vec4(p,1.0);}`;
const DEPTH_FS = `${PREC}void main(){float z=gl_FragCoord.z;vec4 e=fract(z*vec4(1.0,255.0,65025.0,16581375.0));e-=e.yzww*vec4(1.0/255.0,1.0/255.0,1.0/255.0,0.0);gl_FragColor=e;}`;

/** Matriz luz (ortográfica) que cobre a cena inteira — coluna-maior. */
function lightMatrix(center: number[], radius: number) {
  const r = radius * 1.15, eye = center.map((c, i) => c + LIGHT_DIR[i] * r * 2);
  const F = LIGHT_DIR.map((x) => -x);
  let s = [F[1] * 1 - F[2] * 0, F[2] * 0 - F[0] * 1, F[0] * 0 - F[1] * 0];
  const sl = Math.hypot(...s) || 1; s = s.map((x) => x / sl);
  const u = [s[1] * F[2] - s[2] * F[1], s[2] * F[0] - s[0] * F[2], s[0] * F[1] - s[1] * F[0]];
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const view = new Float32Array([s[0], u[0], -F[0], 0, s[1], u[1], -F[1], 0, s[2], u[2], -F[2], 0, -dot(s, eye), -dot(u, eye), dot(F, eye), 1]);
  const near = r * 0.5, far = r * 3.5;
  const proj = new Float32Array([1 / r, 0, 0, 0, 0, 1 / r, 0, 0, 0, 0, -2 / (far - near), 0, 0, 0, -(far + near) / (far - near), 1]);
  return mul(proj, view);
}

export function pieceColor(i: number): [number, number, number] {
  const h = ((i * 137.508) % 360) / 60, c = 0.62, x = c * (1 - Math.abs((h % 2) - 1)), m = 0.24;
  const rgb = h < 1 ? [c, x, 0] : h < 2 ? [x, c, 0] : h < 3 ? [0, c, x] : h < 4 ? [0, x, c] : h < 5 ? [x, 0, c] : [c, 0, x];
  return rgb.map((v) => Math.round((v + m) * 255)) as [number, number, number];
}

function mul(a: Float32Array, b: Float32Array) {
  const o = new Float32Array(16);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s;
  }
  return o;
}

export function Ambiente3DViewer(props: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const cam = useRef({ yaw: -0.6, pitch: 0.45, dist: 4000, target: [0, 0, 0] as number[], panX: 0, panY: 0 });
  const renderRef = useRef<() => void>(() => {});
  const pulsePhase = useRef(0);
  const pickRef = useRef<(x: number, y: number) => number>(() => -1);

  const clampDistance = (distance: number) => Math.max(bounds.radius * 0.12, Math.min(bounds.radius * 14, distance));
  const fitDistance = () => {
    const canvas = canvasRef.current;
    const portraitFactor = canvas ? Math.max(1, canvas.clientHeight / Math.max(1, canvas.clientWidth)) : 1;
    return clampDistance(bounds.radius * 2.6 * portraitFactor);
  };

  const bounds = useMemo(() => {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const p of props.parts) for (const v of p.vertices) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]); }
    if (!Number.isFinite(lo[0])) return { center: [0, 0, 0], radius: 1000 };
    return { center: lo.map((l, k) => (l + hi[k]) / 2), radius: Math.max(200, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2) };
  }, [props.parts]);

  // Camera/pulse frames reuse contacts. Only visibility or physical display positions rebuild them.
  const contacts = useMemo(() => panelContactLines(props.parts, {
    hidden: props.hidden, activeModule: props.activeModule, explode: props.explode, center: bounds.center,
  }), [props.parts, props.hidden, props.activeModule, props.explode, bounds]);
  const contactsRef = useRef(contacts);
  contactsRef.current = contacts;
  const preview = useMemo(() => {
    const data: number[] = [];
    for (const feature of props.previewFeatures ?? []) {
      const color = PROMOB_PREVIEW_LAYERS.find((layer) => layer.key === feature.kind)!.color;
      for (const segment of feature.lines) for (const point of segment) data.push(...point, 0, 0, 1, ...color, 1, 0, 0);
    }
    return data;
  }, [props.previewFeatures]);
  const previewRef = useRef(preview);
  previewRef.current = preview;

  const witnessLines = useMemo(() => {
    const points = props.dimensionWitnesses;
    if (!points) return [];
    const data: number[] = [];
    const length = Math.hypot(...points[1].map((value, i) => value - points[0][i]));
    const size = Math.max(5, Math.min(35, length * .05));
    const add = (point, color) => data.push(...point, 0, 0, 1, ...color, 1, 0, 0);
    for (const point of points) add(point, [.03, .57, .71]);
    points.forEach((point, i) => {
      const color = i ? [1, .42, .06] : [0, .73, .87];
      for (const axis of [0, 1, 2]) {
        add(point.map((v, j) => j === axis ? v - size : v), color);
        add(point.map((v, j) => j === axis ? v + size : v), color);
      }
    });
    return data;
  }, [props.dimensionWitnesses]);
  const witnessLinesRef = useRef(witnessLines);
  witnessLinesRef.current = witnessLines;

  useEffect(() => {
    cam.current = { yaw: -0.6, pitch: 0.45, dist: bounds.radius * 2.6, target: [...bounds.center], panX: 0, panY: 0 };
    renderRef.current();
  }, [bounds, props.resetKey]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext("webgl", { antialias: true, preserveDrawingBuffer: true });
    if (!gl) return;
    const sh = (t: number, s: string) => {
      const shader = gl.createShader(t);
      if (!shader) return null;
      gl.shaderSource(shader, s); gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) { gl.deleteShader(shader); return null; }
      return shader;
    };
    const pr = gl.createProgram(), vertex = sh(gl.VERTEX_SHADER, VS), fragment = sh(gl.FRAGMENT_SHADER, FS);
    if (!pr || !vertex || !fragment) return;
    gl.attachShader(pr, vertex); gl.attachShader(pr, fragment); gl.linkProgram(pr);
    gl.deleteShader(vertex); gl.deleteShader(fragment);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { gl.deleteProgram(pr); return; }
    gl.useProgram(pr);
    const aP = gl.getAttribLocation(pr, "p"), aN = gl.getAttribLocation(pr, "n"), aC = gl.getAttribLocation(pr, "c");
    const aUV = gl.getAttribLocation(pr, "uv");
    const uM = gl.getUniformLocation(pr, "m"), uF = gl.getUniformLocation(pr, "flat_");
    const uT = gl.getUniformLocation(pr, "textured");
    const uAdj = gl.getUniformLocation(pr, "adj"), uTint = gl.getUniformLocation(pr, "tint"), uUvT = gl.getUniformLocation(pr, "uvT");
    const batchCal = new Map<string, SceneMaterialCalibration>();
    gl.uniform1i(gl.getUniformLocation(pr, "image"), 0);
    gl.uniform1i(gl.getUniformLocation(pr, "shadowMap"), 1);
    const uLm = gl.getUniformLocation(pr, "lm"), uShadowOn = gl.getUniformLocation(pr, "shadowOn");
    gl.uniform1f(uShadowOn, 0);

    // Sombras (shadow map com profundidade empacotada em RGBA, compatível com WebGL1). Só visual.
    const SHADOW_SIZE = 2048;
    let shadow: { fb: WebGLFramebuffer; tex: WebGLTexture; rb: WebGLRenderbuffer; prog: WebGLProgram; aP: number; uM: WebGLUniformLocation | null } | null = null;
    const ensureShadow = () => {
      if (shadow) return shadow;
      const dv = sh(gl.VERTEX_SHADER, DEPTH_VS), df = sh(gl.FRAGMENT_SHADER, DEPTH_FS);
      const prog = gl.createProgram();
      if (!dv || !df || !prog) return null;
      gl.attachShader(prog, dv); gl.attachShader(prog, df); gl.linkProgram(prog);
      gl.deleteShader(dv); gl.deleteShader(df);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { gl.deleteProgram(prog); return null; }
      const tex = gl.createTexture(), fb = gl.createFramebuffer(), rb = gl.createRenderbuffer();
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, SHADOW_SIZE, SHADOW_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, SHADOW_SIZE, SHADOW_SIZE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (!ok) { gl.deleteFramebuffer(fb); gl.deleteTexture(tex); gl.deleteRenderbuffer(rb); gl.deleteProgram(prog); return null; }
      shadow = { fb, tex, rb, prog, aP: gl.getAttribLocation(prog, "p"), uM: gl.getUniformLocation(prog, "m") };
      return shadow;
    };
    /** Renderiza o mapa de sombra a partir da luz; retorna false se indisponível. */
    const shadowPass = (solid: Map<string, number[]>) => {
      const s = ensureShadow();
      if (!s) return false;
      const lm = lightMatrix(bounds.center, bounds.radius * (1 + propsRef.current.explode * 1.2));
      gl.bindFramebuffer(gl.FRAMEBUFFER, s.fb);
      gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
      gl.clearColor(1, 1, 1, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(s.prog);
      gl.uniformMatrix4fv(s.uM, false, lm);
      gl.disableVertexAttribArray(aN); gl.disableVertexAttribArray(aC); gl.disableVertexAttribArray(aUV);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      for (const data of solid.values()) {
        if (!data.length) continue;
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(s.aP); gl.vertexAttribPointer(s.aP, 3, gl.FLOAT, false, 48, 0);
        gl.drawArrays(gl.TRIANGLES, 0, data.length / 12);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.useProgram(pr);
      gl.uniformMatrix4fv(uLm, false, lm);
      return true;
    };
    const buf = gl.createBuffer();
    const gpuTextures = new Map<string, WebGLTexture>();
    const images: HTMLImageElement[] = [];
    let disposed = false, textureChars = 0;
    for (const [key, resource] of Object.entries(propsRef.current.textures ?? {}).slice(0, MAX_SCENE_TEXTURES)) {
      if (!safeSceneTexture(resource) || textureChars + resource.image.length > MAX_SCENE_TEXTURE_CHARS) continue;
      textureChars += resource.image.length;
      const img = new Image(); images.push(img);
      img.onload = () => {
        if (disposed) return;
        const tex = gl.createTexture();
        if (!tex) return;
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gpuTextures.set(key, tex); frame(false);
      };
      img.src = resource.image;
    }

    function matrix() {
      const c = cam.current, w = canvas.width, h = canvas.height;
      const cy = Math.cos(c.yaw), sy = Math.sin(c.yaw), cp = Math.cos(c.pitch), sp = Math.sin(c.pitch);
      const eye = [c.target[0] + c.dist * cp * sy, c.target[1] - c.dist * cp * cy, c.target[2] + c.dist * sp];
      const f = c.target.map((t, i) => t - eye[i]); const fl = Math.hypot(...f); const F = f.map((x) => x / fl);
      let s = [F[1] * 1 - F[2] * 0, F[2] * 0 - F[0] * 1, 0]; const sl = Math.hypot(...s) || 1; s = s.map((x) => x / sl);
      const u = [s[1] * F[2] - s[2] * F[1], s[2] * F[0] - s[0] * F[2], s[0] * F[1] - s[1] * F[0]];
      const view = new Float32Array([s[0], u[0], -F[0], 0, s[1], u[1], -F[1], 0, s[2], u[2], -F[2], 0,
        -(s[0] * eye[0] + s[1] * eye[1] + s[2] * eye[2]) + c.panX, -(u[0] * eye[0] + u[1] * eye[1] + u[2] * eye[2]) + c.panY, F[0] * eye[0] + F[1] * eye[1] + F[2] * eye[2], 1]);
      const near = Math.max(1, c.dist / 200), far = c.dist * 20, fov = 1 / Math.tan(0.4), a = w / Math.max(1, h);
      const proj = new Float32Array([fov / a, 0, 0, 0, 0, fov, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0]);
      return mul(proj, view);
    }

    function geometry(pickMode: boolean) {
      const P = propsRef.current;
      const sharedXray = !pickMode && P.sharedLinkContours && P.xray;
      const dimOtherModules = !pickMode && P.dimOtherModules && P.selected >= 0;
      const sharedScanFocus = P.sharedLinkContours && dimOtherModules;
      const useContextOutlines = sharedXray || sharedScanFocus;
      const selectedModule = P.parts[P.selected]?.moduleId || "Sem módulo";
      const center = P.parts.length ? bounds.center : [0, 0, 0];
      const solid = new Map<string, number[]>(), trans = new Map<string, number[]>(), lines: number[] = [], joints: number[] = [];
      const selectionLines: number[] = [];
      P.parts.forEach((part, i) => {
        if (P.hidden.has(i)) return;
        if (P.activeModule && (part.moduleId || "Sem módulo") !== P.activeModule) return;
        if (part.prism) {
          // Parede: prisma do contorno real da planta; nunca selecionável.
          if (pickMode) return;
          const { outline, z0, z1 } = part.prism;
          if (sharedXray) {
            const bottom = outline.map(([x, y]) => [x, y, z0]);
            const top = outline.map(([x, y]) => [x, y, z1]);
            appendPrismEdges(lines, bottom, top, XRAY_WALL_EDGE, 0.35);
            return;
          }
          const alpha = P.xray ? 0.14 : 1;
          const target = (alpha < 1 ? trans : solid).get("|") ?? [];
          (alpha < 1 ? trans : solid).set("|", target);
          batchCal.set("|", NEUTRAL_CALIBRATION);
          const side = part.color.map((x) => x / 255), top = part.edgeColor.map((x) => x / 255);
          const push = (p: number[], n: number[], c: number[]) => target.push(...p, ...n, ...c, alpha, 0, 0);
          for (const [a, b, c] of triangulatePolygon(outline)) {
            for (const k of [a, b, c]) push([outline[k][0], outline[k][1], z1], [0, 0, 1], top);
            for (const k of [a, c, b]) push([outline[k][0], outline[k][1], z0], [0, 0, -1], top);
          }
          const ec = [0.08, 0.08, 0.1];
          outline.forEach((p0, k) => {
            const p1 = outline[(k + 1) % outline.length];
            const dx = p1[0] - p0[0], dy = p1[1] - p0[1], len = Math.hypot(dx, dy) || 1;
            const n = [dy / len, -dx / len, 0];
            const q = [[p0[0], p0[1], z0], [p1[0], p1[1], z0], [p1[0], p1[1], z1], [p0[0], p0[1], z1]];
            for (const v of [0, 1, 2, 0, 2, 3]) push(q[v], n, side);
            for (const [u, v] of [[0, 1], [3, 2], [0, 3]]) lines.push(...q[u], 0, 0, 1, ...ec, 1, 0, 0, ...q[v], 0, 0, 1, ...ec, 1, 0, 0);
          });
          return;
        }
        let vs = part.vertices;
        if (P.explode > 0) {
          const pc = [0, 1, 2].map((k) => vs.reduce((s, v) => s + v[k], 0) / 8);
          const off = pc.map((x, k) => (x - center[k]) * P.explode * 1.2);
          vs = vs.map((v) => v.map((x, k) => x + off[k]) as [number, number, number]);
        }
        const sel = i === P.selected;
        const wall = part.kind === "parede";
        const faded = dimOtherModules && (part.moduleId || "Sem módulo") !== selectedModule;
        // Contornos de referência mantêm o interior legível no Raio-X e no
        // destaque por etiqueta. No destaque, o módulo escaneado mantém as faces.
        if (!sel && (sharedXray || (sharedScanFocus && faded && !wall))) {
          const edge = wall ? XRAY_WALL_EDGE : XRAY_PANEL_EDGE;
          const opacity = wall ? 0.35 : faded ? 0.38 : 0.8;
          if (part.shape) {
            const delta = vs[0].map((x, k) => x - part.vertices[0][k]);
            const translate = (p: number[]) => p.map((x, k) => x + delta[k]);
            for (const ring of [part.shape, ...(part.shape.holes ?? [])]) {
              appendPrismEdges(lines, ring.bottom.map(translate), ring.top.map(translate), edge, opacity);
            }
          } else {
            for (const [a, b] of EDGES) appendEdge(lines, vs[a], vs[b], edge, opacity);
          }
          return;
        }
        const partLines = useContextOutlines && sel ? selectionLines : lines;
        let rgb: number[];
        if (pickMode) rgb = [((i + 1) & 255), ((i + 1) >> 8) & 255, ((i + 1) >> 16) & 255].map((x) => x / 255);
        else rgb = (sel ? (P.pulseSelected ? [40 + 85 * pulsePhase.current, 125 + 100 * pulsePhase.current, 246] : [59, 130, 246]) : P.colorMode === "piece" && part.kind !== "parede" ? pieceColor(i) : part.color).map((x) => x / 255);
        const alpha = pickMode || sel ? 1 : faded && !sharedScanFocus ? 0.16 : P.xray ? 0.14 : 1;
        const batches = alpha < 1 ? trans : solid;
        const thinAxis = part.size.indexOf(Math.min(...part.size));
        if (part.shape) {
          // Painel com contorno real (L, recortes): prisma do contorno, sem a caixa de LIMITS.
          const off = vs[0].map((x, k) => x - part.vertices[0][k]);
          const mv = (p: number[]) => p.map((x, k) => x + off[k]);
          const { outline, bottom, top } = part.shape;
          const F = part.shape.frame;
          const texKey = !pickMode && !sel && P.colorMode === "material" ? part.textureKey ?? "" : "";
          const resource = P.textures?.[texKey];
          const activeKey = gpuTextures.has(texKey) ? texKey : "";
          const calKey = !pickMode && !sel && P.colorMode === "material" ? materialKey(part.materialName || "") : "";
          const edgeCalName = P.materialNames?.[part.edgeMaterial] ?? part.edgeMaterial;
          const edgeCalKey = !pickMode && !sel && P.colorMode === "material" ? materialKey(edgeCalName || "") : "";
          const faceKey = `${activeKey}|${calKey}`, sideKey = `|${edgeCalKey}`;
          batchCal.set(faceKey, (calKey && P.calibrations?.[calKey]) || NEUTRAL_CALIBRATION);
          batchCal.set(sideKey, (edgeCalKey && P.calibrations?.[edgeCalKey]) || NEUTRAL_CALIBRATION);
          const faceT = batches.get(faceKey) ?? []; batches.set(faceKey, faceT);
          const sideT = batches.get(sideKey) ?? []; batches.set(sideKey, sideT);
          const sideRgb = !pickMode && !sel && P.colorMode === "material" ? part.edgeColor.map((x) => x / 255) : rgb;
          const tile = Math.max(...part.size) / Math.max(1, resource?.aspect ?? 1);
          const tileW = tile * (resource?.aspect ?? 1);
          const xs = outline.map((p) => p[0]), ys = outline.map((p) => p[1]);
          const mx = Math.min(...xs), my = Math.min(...ys);
          const sharedShapeSwap = P.sharedLinkGrainOrientation && F
            ? sharedLinkGrainUvSwap(resource?.grainDirection) : null;
          const swap = sharedShapeSwap !== null ? sharedShapeSwap
            : resource?.grainDirection === "vertical" ? (Math.max(...xs) - mx) > (Math.max(...ys) - my)
            : resource?.grainDirection === "horizontal" ? (Math.max(...xs) - mx) < (Math.max(...ys) - my) : false;
          const nrm = (p0: number[], p1: number[], p2: number[]) => {
            const e1 = p1.map((x, k) => x - p0[k]), e2 = p2.map((x, k) => x - p0[k]);
            const c = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
            const l = Math.hypot(...c) || 1; return c.map((x) => x / l);
          };
          const up = top[0].map((x, k) => x - bottom[0][k]);
          const rings = [part.shape, ...(part.shape.holes ?? [])];
          const toW = (x: number, y: number, z: number) => F ? F.o.map((o, i) => o + F.a[i] * x + F.b[i] * y + F.n[i] * z) : [x, y, z];
          const luv = (p: number[]) => { const lx = p[0] - mx, ly = p[1] - my; return swap ? [ly / tileW, lx / tile] : [lx / tileW, ly / tile]; };
          if (F) for (const tri of triangulateWithHoles(outline, (part.shape.holes ?? []).map((h) => h.outline))) {
            const T = tri.map((p) => toW(p[0], p[1], F.z1)), B = tri.map((p) => toW(p[0], p[1], F.z0));
            let order = [0, 1, 2];
            let nTop = nrm(T[0], T[1], T[2]);
            if (nTop[0] * up[0] + nTop[1] * up[1] + nTop[2] * up[2] < 0) { order = [0, 2, 1]; nTop = nTop.map((x) => -x); }
            for (const o of order) faceT.push(...mv(T[o]), ...nTop, ...rgb, alpha, ...luv(tri[o]));
            const nBot = nTop.map((x) => -x);
            for (const o of [order[0], order[2], order[1]]) faceT.push(...mv(B[o]), ...nBot, ...rgb, alpha, ...luv(tri[o]));
          }
          const ec = sel ? [0.1, 0.3, 0.9] : P.sharedLinkContours ? [0.1, 0.11, 0.13] : [0.15, 0.17, 0.2];
          for (const ring of rings) ring.outline.forEach((_, k) => {
            const k1 = (k + 1) % ring.outline.length;
            const q = [mv(ring.bottom[k]), mv(ring.bottom[k1]), mv(ring.top[k1]), mv(ring.top[k])];
            const n = nrm(q[0], q[1], q[2]);
            for (const v of [0, 1, 2, 0, 2, 3]) sideT.push(...q[v], ...n, ...sideRgb, alpha, 0, 0);
            if (!pickMode) for (const [u, v] of [[0, 1], [3, 2], [0, 3]]) appendEdge(partLines, q[u], q[v], ec, 1);
          });
          return;
        }
        for (const [faceIndex, f] of FACES.entries()) {
          const faceAxis = Math.floor(faceIndex / 2);
          const broad = faceAxis === thinAxis;
          const key = !pickMode && !sel && P.colorMode === "material" ? (broad ? part.textureKey : part.edgeTextureKey) ?? "" : "";
          const resource = P.textures?.[key];
          const activeKey = gpuTextures.has(key) ? key : "";
          const calName = broad ? part.materialName : (P.materialNames?.[part.edgeMaterial] ?? part.edgeMaterial);
          const calKey = !pickMode && !sel && P.colorMode === "material" ? materialKey(calName || "") : "";
          const cal = (calKey && P.calibrations?.[calKey]) || NEUTRAL_CALIBRATION;
          const batchKey = `${activeKey}|${calKey}`;
          batchCal.set(batchKey, cal);
          const target = batches.get(batchKey) ?? []; batches.set(batchKey, target);
          const faceRgb = !pickMode && !sel && (P.colorMode === "material" || part.kind === "parede") && !broad ? part.edgeColor.map((x) => x / 255) : rgb;
          const axes = [0, 1, 2].filter((axis) => axis !== faceAxis);
          // Exclusivo no link: usa o eixo LONGITUDINAL local do painel Promob,
          // independente da sua posição no móvel (porta, lateral, tampo ou base).
          // A imagem do catálogo pode ter o desenho horizontal ou vertical.
          const sharedAxes = P.sharedLinkGrainOrientation
            ? sharedLinkFaceGrainUvAxes(faceAxis, thinAxis, resource?.grainDirection)
            : null;
          if (sharedAxes) {
            axes.splice(0, axes.length, ...sharedAxes);
          } else {
            // Mantém intacta a lógica anterior no 3D principal e em peças sem veio.
            if (resource?.grainDirection === "vertical" && part.size[axes[0]] > part.size[axes[1]]) axes.reverse();
            if (resource?.grainDirection === "horizontal" && part.size[axes[0]] < part.size[axes[1]]) axes.reverse();
          }
          const aspect = resource?.aspect ?? 1;
          const tileHeight = Math.max(...part.size) / Math.max(1, aspect);
          const tileWidth = tileHeight * aspect;
          const [a, b, c] = [vs[f[0]], vs[f[1]], vs[f[2]]];
          const e1 = b.map((x, k) => x - a[k]), e2 = c.map((x, k) => x - a[k]);
          const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
          for (const k of [f[0], f[1], f[2], f[0], f[2], f[3]]) {
            const local = [k >> 2, (k >> 1) & 1, k & 1];
            target.push(...vs[k], ...n, ...faceRgb, alpha,
              local[axes[0]] * part.size[axes[0]] / tileWidth,
              local[axes[1]] * part.size[axes[1]] / tileHeight);
          }
        }
        if (!pickMode) {
          const ec = sel ? [0.1, 0.3, 0.9] : part.kind === "parede" ? [0.08, 0.08, 0.1] : P.sharedLinkContours ? [0.1, 0.11, 0.13] : [0.15, 0.17, 0.2];
          for (const [a, b] of EDGES) appendEdge(partLines, vs[a], vs[b], ec, 1);
        }
      });
      if (!pickMode && !sharedXray) for (const contact of contactsRef.current) {
        // Neutral black joints are independent of the blue selected-piece outline.
        // In Xray/dim mode, attenuate rather than creating opaque phantom seams.
        const faded = dimOtherModules && contact.panels.some((i) =>
          (P.parts[i]?.moduleId || "Sem módulo") !== selectedModule);
        if (sharedScanFocus && faded) continue;
        const alpha = faded ? 0.16 : P.xray ? 0.14 : 1;
        for (const point of [contact.a, contact.b]) joints.push(...point, 0, 0, 1, 0, 0, 0, alpha, 0, 0);
      }
      return { solid, trans, lines, joints, selectionLines, useContextOutlines };
    }

    function draw(data: number[], mode: number, textureKey = "") {
      if (!data.length) return;
      const [texKey, calKey] = textureKey.split("|");
      const cal = batchCal.get(textureKey) ?? NEUTRAL_CALIBRATION;
      const tint = hexRgb(cal.tint) ?? [255, 255, 255];
      gl.uniform4f(uAdj, cal.brightness, cal.contrast, cal.saturation, cal.textureMix);
      gl.uniform3f(uTint, tint[0] / 255, tint[1] / 255, tint[2] / 255);
      gl.uniform2f(uUvT, cal.scale, cal.rotation === 90 ? 1 : 0);
      void calKey;
      const texture = gpuTextures.get(texKey ?? "");
      gl.uniform1f(uT, texture ? 1 : 0);
      if (texture) gl.bindTexture(gl.TEXTURE_2D, texture);
      gl!.bindBuffer(gl!.ARRAY_BUFFER, buf);
      gl!.bufferData(gl!.ARRAY_BUFFER, new Float32Array(data), gl!.DYNAMIC_DRAW);
      const st = 48;
      gl!.enableVertexAttribArray(aP); gl!.vertexAttribPointer(aP, 3, gl!.FLOAT, false, st, 0);
      gl!.enableVertexAttribArray(aN); gl!.vertexAttribPointer(aN, 3, gl!.FLOAT, false, st, 12);
      gl!.enableVertexAttribArray(aC); gl!.vertexAttribPointer(aC, 4, gl!.FLOAT, false, st, 24);
      gl.enableVertexAttribArray(aUV); gl.vertexAttribPointer(aUV, 2, gl.FLOAT, false, st, 40);
      gl!.drawArrays(mode, 0, data.length / 12);
    }

    function frame(pickMode: boolean) {
      if (disposed) return;
      const sharedLinkContours = !pickMode && !!propsRef.current.sharedLinkContours;
      const d = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(canvas.clientWidth * d), h = Math.round(canvas.clientHeight * d);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl!.viewport(0, 0, w, h);
      const bg = getComputedStyle(canvas).getPropertyValue("--viewer-bg").trim();
      if (pickMode) gl!.clearColor(0, 0, 0, 1);
      else { const m = bg.match(/\d+/g); gl!.clearColor(m ? +m[0] / 255 : 0.93, m ? +m[1] / 255 : 0.94, m ? +m[2] / 255 : 0.95, 1); }
      gl!.clear(gl!.COLOR_BUFFER_BIT | gl!.DEPTH_BUFFER_BIT);
      gl!.enable(gl!.DEPTH_TEST);
      gl!.depthMask(true);
      gl!.depthFunc(gl!.LESS);
      const g = geometry(pickMode);
      const useShadow = !pickMode && !!propsRef.current.shadows && shadowPass(g.solid);
      if (useShadow) {
        gl.viewport(0, 0, w, h);
        gl.useProgram(pr);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, shadow.tex); gl.activeTexture(gl.TEXTURE0);
      }
      gl.uniform1f(uShadowOn, useShadow ? 1 : 0);
      gl!.uniformMatrix4fv(uM, false, matrix());
      gl!.uniform1f(uF, pickMode ? 1 : 0);
      gl!.disable(gl!.BLEND);
      // Leve deslocamento SOMENTE das faces opacas no depth buffer.
      // Uma aresta de uma peça que encosta na face de outra pode ter a mesma
      // profundidade e desaparecer com o teste LESS. Afastar apenas as faces
      // conserva o teste de oclusão: linhas internas ficam visíveis nas
      // junções em T/L sem atravessar peças posicionadas à frente.
      // No picking não deslocar a geometria: mantém a seleção fiel.
      if (!pickMode) {
        gl!.enable(gl!.POLYGON_OFFSET_FILL);
        gl!.polygonOffset(sharedLinkContours ? 2 : 1, sharedLinkContours ? 3 : 2);
      }
      for (const [key, data] of g.solid) draw(data, gl.TRIANGLES, key);
      if (!pickMode) {
        gl!.disable(gl!.POLYGON_OFFSET_FILL);
        gl!.uniform1f(uF, 1);
        // Arestas empatadas em profundidade passam nas junções. No Raio-X,
        // apenas a peça selecionada grava profundidade para ocluir o fundo.
        if (sharedLinkContours) { gl!.depthFunc(gl!.LEQUAL); gl!.depthMask(false); }
        if (g.useContextOutlines) {
          gl!.enable(gl!.BLEND);
          gl!.blendFunc(gl!.SRC_ALPHA, gl!.ONE_MINUS_SRC_ALPHA);
        }
        draw(g.lines, gl!.LINES);
        draw(g.selectionLines, gl!.LINES);
        if (sharedLinkContours) { gl!.depthFunc(gl!.LESS); gl!.depthMask(true); }
        gl!.uniform1f(uF, 0);
        gl!.enable(gl!.BLEND); gl!.blendFunc(gl!.SRC_ALPHA, gl!.ONE_MINUS_SRC_ALPHA); gl!.depthMask(false);
        for (const [key, data] of g.trans) draw(data, gl.TRIANGLES, key);
        // One thin batched draw, depth-tested against ALL opaque objects.
        // No depth override, no camera-facing displacement; polygon offset is fill-only.
        gl!.uniform1f(uF, 1);
        gl!.lineWidth(1);
        if (sharedLinkContours) gl!.depthFunc(gl!.LEQUAL);
        draw(g.joints, gl!.LINES);
        if (sharedLinkContours) gl!.depthFunc(gl!.LESS);
        if (previewRef.current.length) {
          gl!.depthFunc(gl!.LEQUAL);
          draw(previewRef.current, gl!.LINES);
          gl!.depthFunc(gl!.LESS);
        }
        if (witnessLinesRef.current.length) {
          gl!.disable(gl!.DEPTH_TEST);
          draw(witnessLinesRef.current, gl!.LINES);
          gl!.enable(gl!.DEPTH_TEST);
        }
        gl!.uniform1f(uF, 0);
        gl!.depthMask(true);
      }
      if (!pickMode) canvas.dataset.sceneReady = "true";
    }
    renderRef.current = () => frame(false);
    pickRef.current = (x, y) => {
      frame(true);
      const d = canvas.width / canvas.clientWidth, px = new Uint8Array(4);
      gl.readPixels(Math.round(x * d), Math.round(canvas.height - y * d), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      frame(false);
      return px[0] + (px[1] << 8) + (px[2] << 16) - 1;
    };
    frame(false);
    let lastFitRatio = 1;
    const ro = new ResizeObserver(() => {
      const nextFitRatio = Math.max(1, canvas.clientHeight / Math.max(1, canvas.clientWidth));
      if (Number.isFinite(nextFitRatio) && lastFitRatio > 0 && Math.abs(nextFitRatio - lastFitRatio) > 0.08) {
        cam.current.dist = clampDistance(cam.current.dist * nextFitRatio / lastFitRatio);
        lastFitRatio = nextFitRatio;
      }
      frame(false);
    });
    ro.observe(canvas);

    const pointers = new Map<number, { x: number; y: number }>();
    let drag: { x: number; y: number; btn: number; moved: boolean } | null = null;
    let pinch: { distance: number; centerX: number; centerY: number } | null = null;
    const pinchState = () => {
      const points = [...pointers.values()];
      if (points.length < 2) return null;
      const [a, b] = points;
      return { distance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)), centerX: (a.x + b.x) / 2, centerY: (a.y + b.y) / 2 };
    };
    const down = (e: PointerEvent) => {
      try { canvas.setPointerCapture(e.pointerId); } catch { /* evento sintético ou captura indisponível */ }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) drag = { x: e.clientX, y: e.clientY, btn: e.button === 0 && !e.shiftKey ? 0 : 2, moved: false };
      else { pinch = pinchState(); drag = null; }
    };
    const move = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size >= 2) {
        const next = pinchState();
        if (!next || !pinch) { pinch = next; return; }
        const c = cam.current;
        c.dist = clampDistance(c.dist * pinch.distance / next.distance);
        const k = c.dist / Math.max(1, canvas.clientHeight) * 0.8;
        c.panX += (next.centerX - pinch.centerX) * k;
        c.panY -= (next.centerY - pinch.centerY) * k;
        pinch = next;
        frame(false);
        return;
      }
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 2) drag.moved = true;
      drag.x = e.clientX; drag.y = e.clientY;
      const c = cam.current;
      if (drag.btn === 0) { c.yaw -= dx * 0.008; c.pitch = Math.max(-1.5, Math.min(1.5, c.pitch + dy * 0.008)); }
      else { const k = c.dist / canvas.clientHeight * 0.8; c.panX += dx * k; c.panY -= dy * k; }
      frame(false);
    };
    const up = (e: PointerEvent) => {
      if (drag && !drag.moved && drag.btn === 0) {
        const r = canvas.getBoundingClientRect();
        propsRef.current.onSelect(pickRef.current(e.clientX - r.left, e.clientY - r.top));
      }
      pointers.delete(e.pointerId);
      pinch = pinchState();
      drag = null;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1);
      cam.current.dist = clampDistance(cam.current.dist * Math.exp(dy * 0.0015));
      frame(false);
    };
    const ctx = (e: Event) => e.preventDefault();
    canvas.addEventListener("pointerdown", down); canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up); canvas.addEventListener("wheel", wheel, { passive: false });
    canvas.addEventListener("contextmenu", ctx);
    return () => {
      disposed = true;
      renderRef.current = () => {};
      pickRef.current = () => -1;
      for (const img of images) { img.onload = null; img.src = ""; }
      for (const tex of gpuTextures.values()) gl.deleteTexture(tex);
      gl.deleteBuffer(buf); gl.deleteProgram(pr);
      if (shadow) { gl.deleteFramebuffer(shadow.fb); gl.deleteTexture(shadow.tex); gl.deleteRenderbuffer(shadow.rb); gl.deleteProgram(shadow.prog); }
      ro.disconnect();
      canvas.removeEventListener("pointerdown", down); canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up); canvas.removeEventListener("wheel", wheel); canvas.removeEventListener("contextmenu", ctx);
    };
  }, [bounds, props.textures]);

  useEffect(() => {
    const p = props.parts[props.selected];
    if (!props.focusKey || !p) return;
    const lo = [0, 1, 2].map((k) => Math.min(...p.vertices.map((v) => v[k])));
    const hi = [0, 1, 2].map((k) => Math.max(...p.vertices.map((v) => v[k])));
    const c = cam.current;
    c.target = lo.map((l, k) => (l + hi[k]) / 2);
    c.panX = 0; c.panY = 0;
    c.dist = Math.max(600, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) * 2.5);
    renderRef.current();
  }, [props.focusKey]);

  useEffect(() => {
    const feature = props.previewFocus?.feature;
    if (!feature) return;
    cam.current.target = [...feature.position];
    cam.current.panX = 0;
    cam.current.panY = 0;
    cam.current.dist = Math.max(110, feature.span * 2.8);
    renderRef.current();
  }, [props.previewFocus?.key]);

  useEffect(() => {
    const points = props.dimensionWitnesses;
    if (!points) return;
    const [a, b] = points;
    cam.current.target = a.map((value, i) => (value + b[i]) / 2);
    cam.current.dist = Math.max(110, Math.hypot(...a.map((value, i) => value - b[i])) * 2.6);
    cam.current.panX = 0;
    cam.current.panY = 0;
    renderRef.current();
  }, [props.dimensionWitnesses]);

  useEffect(() => {
    const action = props.viewAction;
    if (!action) return;
    if (action.type === "fit") {
      cam.current = { yaw: -0.6, pitch: 0.45, dist: fitDistance(), target: [...bounds.center], panX: 0, panY: 0 };
    } else {
      cam.current.dist = clampDistance(cam.current.dist * (action.type === "zoom-in" ? 0.78 : 1.28));
    }
    renderRef.current();
  }, [props.viewAction?.key]);

  useEffect(() => {
    if (!props.pulseSelected || props.selected < 0) { pulsePhase.current = 0; renderRef.current(); return; }
    let frame = 0;
    let raf = 0;
    const animate = (now: number) => {
      pulsePhase.current = (1 + Math.sin(now * 0.005)) / 2;
      // Limita a atualização a ~20 FPS para evitar gasto excessivo no celular.
      if (now - frame >= 50) { frame = now; renderRef.current(); }
      raf = requestAnimationFrame(animate);
    };
    raf = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(raf);
  }, [props.pulseSelected, props.selected]);
  useEffect(() => { renderRef.current(); }, [props.selected, props.hidden, props.activeModule, props.dimOtherModules, props.explode, props.xray, props.shadows, props.colorMode, props.parts, props.calibrations, preview]);

  return <canvas ref={canvasRef} className="viewer-3d h-full w-full touch-none cursor-grab" aria-label="Visualização 3D do ambiente" />;
}
