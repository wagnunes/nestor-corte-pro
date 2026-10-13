import { useEffect, useRef } from "react";
import type { SceneTexture } from "@/lib/cnc/promob-3d";
import { applyCalibration, hexRgb, type SceneMaterialCalibration } from "@/lib/cnc/scene-appearance";

/** Amostra 2D com a mesma fórmula do shader (cor, escala e giro do veio). */
export function CalibrationSwatch({ label, color, texture, cal }: { label: string; color: [number, number, number]; texture?: SceneTexture | undefined; cal: SceneMaterialCalibration }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current; if (!canvas) return;
    const ctx = canvas.getContext("2d"); if (!ctx) return;
    const W = canvas.width, H = canvas.height;
    let cancelled = false;
    const paint = (src: ImageData | null) => {
      if (cancelled) return;
      const out = ctx.createImageData(W, H);
      const tint = hexRgb(cal.tint) ?? [255, 255, 255];
      void tint;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        let rgb: [number, number, number] = color;
        if (src) {
          let u = x / W, v = y / H;
          if (cal.rotation === 90) [u, v] = [v, u];
          u = ((u / cal.scale) % 1 + 1) % 1; v = ((v / cal.scale) % 1 + 1) % 1;
          const i = (Math.floor(v * src.height) * src.width + Math.floor(u * src.width)) * 4;
          const m = cal.textureMix;
          rgb = [0, 1, 2].map((k) => color[k]! * (1 - m) + src.data[i + k]! * m) as [number, number, number];
        }
        const c = applyCalibration(rgb, cal);
        const o = (y * W + x) * 4;
        out.data[o] = c[0]; out.data[o + 1] = c[1]; out.data[o + 2] = c[2]; out.data[o + 3] = 255;
      }
      ctx.putImageData(out, 0, 0);
    };
    if (!texture) { paint(null); return; }
    const img = new Image();
    img.onload = () => {
      const t = document.createElement("canvas"); t.width = Math.min(256, img.width); t.height = Math.max(1, Math.round(t.width / (img.width / img.height)));
      const tc = t.getContext("2d"); if (!tc) return paint(null);
      tc.drawImage(img, 0, 0, t.width, t.height);
      paint(tc.getImageData(0, 0, t.width, t.height));
    };
    img.src = texture.image;
    return () => { cancelled = true; img.onload = null; };
  }, [color, texture, cal]);
  return (
    <figure className="min-w-0">
      <canvas ref={ref} width={120} height={120} className="aspect-square w-full rounded border border-border" aria-label={`Amostra ${label}`} />
      <figcaption className="mt-1 text-center text-xs text-muted-foreground">{label}</figcaption>
    </figure>
  );
}
