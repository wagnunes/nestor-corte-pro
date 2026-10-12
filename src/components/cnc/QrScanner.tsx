import { useEffect, useRef, useState } from "react";
import { Camera, CameraOff, ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Leitura por câmera (BarcodeDetector nativo ou jsQR) ou por leitor USB/digitação. */
export function QrScanner({ onCode, autoStart = false, compact = false }: { onCode: (code: string) => void; autoStart?: boolean; compact?: boolean }) {
  const [text, setText] = useState("");
  const [on, setOn] = useState(autoStart);
  const [err, setErr] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);
  const cb = useRef(onCode);
  cb.current = onCode;

  useEffect(() => {
    if (!on) return;
    let stream: MediaStream | null = null, raf = 0, stop = false, last = "", lastAt = 0;
    const canvas = document.createElement("canvas");
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 1280 } } });
        if (stop) { stream.getTracks().forEach((t) => t.stop()); return; }
        const v = videoRef.current;
        if (!v) { stream.getTracks().forEach((t) => t.stop()); return; }
        v.srcObject = stream; await v.play();
        const BD = (window as unknown as { BarcodeDetector?: new (o: object) => { detect: (s: CanvasImageSource) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;
        const detector = BD ? new BD({ formats: ["qr_code", "code_128"] }) : null;
        const jsQR = detector ? null : (await import("jsqr")).default;
        const tick = async () => {
          if (stop) return;
          let value = "";
          if (v.readyState >= 2) {
            if (detector) value = (await detector.detect(v).catch(() => []))[0]?.rawValue ?? "";
            else if (jsQR) {
              canvas.width = v.videoWidth; canvas.height = v.videoHeight;
              const ctx = canvas.getContext("2d", { willReadFrequently: true });
              if (!ctx) return;
              ctx.drawImage(v, 0, 0);
              value = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)?.data ?? "";
            }
          }
          const now = Date.now();
          if (value && (value !== last || now - lastAt > 2500)) { last = value; lastAt = now; cb.current(value.trim()); }
          if (stop) return;
          raf = requestAnimationFrame(tick);
        };
        tick();
      } catch {
        stream?.getTracks().forEach((t) => t.stop());
        if (stop) return;
        setErr("Câmera indisponível. Verifique a permissão do navegador.");
        setOn(false);
      }
    })();
    return () => { stop = true; cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); };
  }, [on]);

  return (
    <div className="space-y-2">
      {!compact && <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { onCode(text.trim()); setText(""); } }}>
        <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Bipe ou digite o código" className="h-8" />
        <Button size="sm" type="submit" variant="outline" aria-label="Localizar"><ScanLine className="h-4 w-4" /></Button>
        <Button size="sm" type="button" variant={on ? "default" : "outline"} onClick={() => { setErr(""); setOn(!on); }} aria-label="Câmera">
          {on ? <CameraOff className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
        </Button>
      </form>}
      {on && (
        <div className={`relative mx-auto aspect-square w-full overflow-hidden rounded border border-border bg-muted ${compact ? "max-w-36" : "max-w-md"}`}>
          <video ref={videoRef} muted playsInline aria-label="Câmera de leitura de etiquetas" className="h-full w-full object-cover" />
          <div className="pointer-events-none absolute inset-[16%] rounded border-2 border-primary shadow-[0_0_0_999px_color-mix(in_oklab,var(--background)_52%,transparent)]" aria-hidden="true" />
        </div>
      )}
      {err && <p className="text-xs text-destructive">{err}</p>}
      {compact && !on && <Button size="sm" variant="outline" className="w-full" onClick={() => { setErr(""); setOn(true); }}><Camera className="mr-1 h-4 w-4" />Tentar novamente</Button>}
    </div>
  );
}
