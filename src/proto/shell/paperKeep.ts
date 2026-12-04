// A paper's words go to the backend once, when it is opened on a saved whiteboard (convex/paperText.ts), so a test question or
// a lesson on an idea from it quotes the paper. It is the text pdf.js already reads from the file the panel draws.
import {useEffect, useRef} from 'react';
import {useMutation} from 'convex/react';
import {api} from '../../../convex/_generated/api';
import type {Id} from '../../../convex/_generated/dataModel';

const KEEP_CHARS = 120_000;
type Paper = {src?: string; title?: string; kind: string | null};

/** "[Page 3]\n..." blocks (PaperPdf.tsx pagesText) as pages. */
export const pagesOfText = (text: string) => text.split(/^\[Page (\d+)\]\n/m).slice(1).reduce<{page: number; text: string}[]>((out, x, i, all) => (i % 2 ? out : [...out, {page: Number(x), text: (all[i + 1] ?? '').trim()}]), []).filter(p => p.text);

export function useKeepPapers(boardId: string | undefined, panes: Paper[], pdfUrlOf: (p: never) => string | null) {
  const keep = useMutation(api.paperText.keep), done = useRef(new Set<string>());
  const papers = panes.filter(p => p.kind === 'doc' && p.src && pdfUrlOf(p as never)).map(p => `${p.src}\n${p.title ?? ''}\n${pdfUrlOf(p as never)}`).join('\n\n');
  useEffect(() => {
    if (!boardId) return;
    for (const one of papers.split('\n\n').filter(Boolean)) {
      const [src, title, url] = one.split('\n'), key = `${boardId}|${src}`;
      if (done.current.has(key)) continue;
      done.current.add(key);
      void import('./PaperPdf').then(m => m.pagesText(url, 1, 5000, KEEP_CHARS))
        .then(r => { const pages = pagesOfText(r.text); if (pages.length) return keep({boardId: boardId as Id<'whiteboards'>, src, title: title || 'the paper', pages}); })
        .catch(() => done.current.delete(key));
    }
  }, [boardId, papers, keep]);
}
