import 'katex/dist/katex.min.css';
import 'ari-plot/plot.css';
import katex from 'katex';
import {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState} from 'react';
import {Dialog} from '@astryxdesign/core/Dialog';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Layout';
import {Button} from '@astryxdesign/core/Button';
import {XMarkIcon} from '@heroicons/react/20/solid';
import {T} from '../App';
import {Markdown} from '@astryxdesign/core/Markdown';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {mountPlot, type PlotHandle} from 'ari-plot';
import {Heading, Text} from '@astryxdesign/core/Text';
import type {PlotAsk} from './types';
import {normalizeMathDelimiters} from './math';

const renderLatex = (latex: string, el: HTMLElement) => katex.render(latex, el, {throwOnError: false});

// Set around the thread, so a plot's "Ask about this graph" button hands its current state to the composer.
export const PlotAskContext = createContext<((ask: PlotAsk) => void) | null>(null);

const dataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result));
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

const PLOT_HEIGHT = 300;

// mountPlot rather than ari-plot/react: its handle moves the live plot into the dialog and back, camera and sliders intact.
function PlotBlock({source}: {source: string}) {
  const box = useRef<HTMLDivElement>(null);
  const ask = useContext(PlotAskContext);
  const latest = useRef(ask);
  latest.current = ask;
  const handle = useRef<PlotHandle | null>(null);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const plot = mountPlot(box.current!, {
      source, height: PLOT_HEIGHT, renderLatex, onExpand: () => setExpanded(true),
      onAsk: latest.current ? (edited, png) => void dataUrl(png).then(image => latest.current?.({original: source, edited, image})) : undefined,
    });
    handle.current = plot;
    return () => { plot.destroy(); handle.current = null; };
  }, [source]);

  const big = useCallback((node: HTMLDivElement | null) => {
    if (!node || !handle.current) return;
    handle.current.moveTo(node);
    handle.current.setHeight(Math.round(window.innerHeight * 0.62));
  }, []);
  function close() {
    if (handle.current && box.current) {
      handle.current.moveTo(box.current);
      handle.current.setHeight(PLOT_HEIGHT);
    }
    setExpanded(false);
    // The dialog's own focus return lands on <body>: its trigger moved with the plot.
    requestAnimationFrame(() => box.current?.querySelector<HTMLElement>('[aria-label="Expand"]')?.focus());
  }
  return (
    <>
      <div ref={box} className="desk-plot" />
      <Dialog isOpen={expanded} onOpenChange={open => { if (!open) close(); }} width="min(1100px, calc(100vw - 32px))" maxHeight="94dvh">
        <VStack gap={3}>
          <HStack gap={3} vAlign="center">
            <StackItem size="fill"><Heading level={3}>Graph</Heading></StackItem>
            <Button size="sm" variant="ghost" isIconOnly icon={<XMarkIcon />} label="Close" onClick={close} />
          </HStack>
          {expanded && <div ref={big} className="desk-plot-big" />}
        </VStack>
      </Dialog>
    </>
  );
}

const components = {
  code: ({code, language}: {code: string; language?: string}) =>
    language === 'plot' ? <PlotBlock source={code} /> : <CodeBlock code={code} language={language} />,
  math: ({value, display}: {value: string; display: 'inline' | 'block'}) => (
    <span dangerouslySetInnerHTML={{__html: katex.renderToString(value, {displayMode: display === 'block', throwOnError: false})}} />
  ),
};

// While an answer streams, a half-written plot block would remount the plot on every piece; it draws once complete.
const streamingComponents = {
  ...components,
  code: ({code, language}: {code: string; language?: string}) =>
    language === 'plot' ? <div className="desk-plot desk-plot-pending"><Text type="supporting">Drawing a plot…</Text></div> : components.code({code, language}),
};

export function Answer({children, isStreaming = false}: {children: string; isStreaming?: boolean}) {
  return (
    <Markdown density="compact" headingLevelStart={3} isStreaming={isStreaming} components={isStreaming ? streamingComponents : components}>
      {normalizeMathDelimiters(isStreaming ? children.replace(/[ \t]*—[ \t]*/g, ', ') : children)}
    </Markdown>
  );
}

// A local document's images are relative to its media folder and carry their size as #<width>x<height>.
function DocImage({src, alt, media}: {src: string; alt: string; media: string}) {
  const [path, size] = src.split('#');
  const [w, h] = (size ?? '').split('x').map(Number);
  const url = /^[a-z]+:|^\//i.test(path) ? path : `/desk/media?t=${T}&k=${media}&f=${encodeURIComponent(path)}`;
  return <img className="desk-img" src={url} alt={alt} width={w || undefined} height={h || undefined} loading="lazy" />;
}

export function DocText({children, media}: {children: string; media: string}) {
  const withImages = useMemo(() => ({...components, image: (p: {src: string; alt: string}) => <DocImage {...p} media={media} />}), [media]);
  return <Markdown headingLevelStart={2} components={withImages}>{children}</Markdown>;
}
