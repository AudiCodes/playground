// The Sketch panel. Its drawing surface is the Excalidraw editor (SketchEngine.tsx), a large download, so nothing of it
// loads until a sketch panel is on screen; until then the panel shows its paper and one line of text.
import './sketchx.css';
import {Suspense, lazy} from 'react';
import type {SketchPane} from './sketchScene';

export type {SketchPane};
const Engine = lazy(() => import('./SketchEngine'));

export function Sketch(p: {pane: SketchPane; set: (p: Partial<SketchPane>) => void; onDrawn: (ns: number[]) => void; onAsk?: (png: File) => string | null}) {
  return (
    <div className="p-xd">
      <Suspense fallback={<p className="p-xd-wait">Opening the sketchpad</p>}><Engine {...p} /></Suspense>
    </div>
  );
}
