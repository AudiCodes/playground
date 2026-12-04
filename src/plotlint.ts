// Node CLI for desk.py: reads {plots: string[], math: {tex, display}[]} on stdin and writes
// {plots: PlotError[][], math: (string | null)[]}, the same per-line errors the page would show, and KaTeX's message or null.
import {parsePlot} from 'ari-plot';
import katex from 'katex';

declare const process: {
  stdin: {setEncoding(e: string): void; on(event: 'data' | 'end', f: (chunk: string) => void): void};
  stdout: {write(s: string): void};
};

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => (input += chunk));
process.stdin.on('end', () => {
  const {plots = [], math = []} = JSON.parse(input) as {plots?: string[]; math?: {tex: string; display: boolean}[]};
  process.stdout.write(JSON.stringify({
    plots: plots.map(source => parsePlot(source).errors),
    math: math.map(({tex, display}) => {
      try {
        katex.renderToString(tex, {displayMode: display, throwOnError: true, strict: 'ignore'});
        return null;
      } catch (e) {
        return e instanceof Error ? e.message : String(e);
      }
    }),
  }));
});
