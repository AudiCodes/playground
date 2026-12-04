import {useEffect, useRef, useState} from 'react';

// A pad for working the math out. The shell's Sketch panel is not exported, so this is the small version: pen and clear.
export function Scratch({onClose}: {onClose?: () => void}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const last = useRef<[number, number] | null>(null);
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const c = ref.current!;
    const fit = () => {
      const r = c.getBoundingClientRect(), d = devicePixelRatio;
      if (!r.width || !r.height) return;
      const keep = c.width ? c.getContext('2d')!.getImageData(0, 0, c.width, c.height) : null;
      c.width = r.width * d; c.height = r.height * d;
      const g = c.getContext('2d')!;
      if (keep) g.putImageData(keep, 0, 0);
      g.setTransform(d, 0, 0, d, 0, 0); g.lineCap = 'round'; g.lineJoin = 'round';
    };
    const ro = new ResizeObserver(fit);
    ro.observe(c);
    return () => ro.disconnect();
  }, []);
  const at = (e: React.PointerEvent): [number, number] => { const r = ref.current!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const clear = () => { const c = ref.current!; c.getContext('2d')!.clearRect(0, 0, c.width, c.height); setDrawn(false); };
  return (
    <aside className="d-scratch" aria-label="Scratch pad">
      <div className="d-scratch-bar">
        <span className="d-eyebrow">Scratch pad</span>
        <span className="d-scratch-acts">
          <button className="p-btn p-btn-sm" disabled={!drawn} onClick={clear}>Clear</button>
          {onClose && <button className="p-btn p-btn-sm" onClick={onClose}>Close</button>}
        </span>
      </div>
      <canvas ref={ref} className="d-scratch-canvas" aria-label="Draw your working here"
        onPointerDown={e => { ref.current!.setPointerCapture(e.pointerId); last.current = at(e); setDrawn(true); }}
        onPointerMove={e => {
          if (!last.current) return;
          const g = ref.current!.getContext('2d')!, p = at(e);
          g.lineWidth = 2.2; g.strokeStyle = getComputedStyle(ref.current!).color;
          g.beginPath(); g.moveTo(...last.current); g.lineTo(...p); g.stroke(); last.current = p;
        }}
        onPointerUp={() => { last.current = null; }} onPointerCancel={() => { last.current = null; }} />
      {!drawn && <p className="d-scratch-hint" aria-hidden="true">Work it out here</p>}
    </aside>
  );
}
