// The Code panel (local app only): real files under ~/code in an editor, and a real shell in a terminal under it.
// Nothing is run for the learner: no run button, no venv made for them. They type `python3`, `pytest` and the rest.
// Files and the shell come from local/code-server.mjs through the dev server's /__code proxy (vite.config.ts).
import {useEffect, useRef, useState} from 'react';
import {EditorState} from '@codemirror/state';
import {EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection} from '@codemirror/view';
import {defaultKeymap, history, historyKeymap, indentWithTab} from '@codemirror/commands';
import {bracketMatching, indentOnInput, indentUnit, syntaxHighlighting, HighlightStyle} from '@codemirror/language';
import {python} from '@codemirror/lang-python';
import {tags} from '@lezer/highlight';
import {Terminal} from '@xterm/xterm';
import {FitAddon} from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import {Answer} from '../../desk/Answer';
import './code.css';

// src: the folder (under ~/code); file: the open file, relative to it; read: show that one file as a page to read, no editor or shell
export type CodePane = {src?: string; file?: string; read?: boolean};
type Entry = {path: string; dir: boolean};

const API = '/__code';

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(API + path, init);
  const body = await r.json().catch(() => ({error: `The code service answered ${r.status}.`}));
  if (!r.ok) throw new Error(body.error ?? `The code service answered ${r.status}.`);
  return body as T;
}

const style = HighlightStyle.define([
  {tag: tags.keyword, color: 'var(--cd-kw)'},
  {tag: [tags.string, tags.special(tags.string)], color: 'var(--cd-str)'},
  {tag: tags.comment, color: 'var(--cd-com)', fontStyle: 'italic'},
  {tag: [tags.number, tags.bool, tags.null], color: 'var(--cd-num)'},
  {tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: 'var(--cd-fn)'},
  {tag: [tags.definition(tags.variableName), tags.className], color: 'var(--cd-def)'},
]);

function Editor({text, onChange, onSave}: {text: string; onChange: (s: string) => void; onSave: () => unknown}) {
  const host = useRef<HTMLDivElement>(null), view = useRef<EditorView | null>(null);
  const cb = useRef({onChange, onSave}); cb.current = {onChange, onSave};
  useEffect(() => {
    const v = new EditorView({parent: host.current!, state: EditorState.create({doc: text, extensions: [
      lineNumbers(), highlightActiveLineGutter(), highlightActiveLine(), drawSelection(), history(), indentOnInput(), bracketMatching(),
      indentUnit.of('    '), python(), syntaxHighlighting(style),
      keymap.of([{key: 'Mod-s', preventDefault: true, run: () => { cb.current.onSave(); return true; }}, indentWithTab, ...defaultKeymap, ...historyKeymap]),
      EditorView.updateListener.of(u => { if (u.docChanged) cb.current.onChange(u.state.doc.toString()); }),
    ]})});
    view.current = v;
    return () => v.destroy();
  }, []);  // eslint-disable-line react-hooks/exhaustive-deps -- one editor per open file (keyed by the caller)
  return <div className="cd-editor" ref={host} />;
}

function Term({cwd}: {cwd: string}) {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'connecting' | 'open' | 'closed'>('connecting');
  const [gen, setGen] = useState(0);
  useEffect(() => {
    const term = new Terminal({fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 12.5, cursorBlink: true, allowProposedApi: false,
      theme: {background: '#141414', foreground: '#e6e6e6', cursor: '#e6e6e6', selectionBackground: '#3a3d41'}});
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host.current!);
    try { fit.fit(); } catch { /* not laid out yet */ }
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}${API}/pty?cwd=${encodeURIComponent(cwd)}&cols=${term.cols}&rows=${term.rows}`);
    ws.onopen = () => { setState('open'); term.focus(); };
    ws.onmessage = e => term.write(typeof e.data === 'string' ? e.data : '');
    ws.onclose = () => { setState('closed'); term.write('\r\n\x1b[2m[shell ended]\x1b[0m\r\n'); };
    const input = term.onData(d => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({t: 'in', d})); });
    const ro = new ResizeObserver(() => {
      try { fit.fit(); } catch { return; }
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({t: 'resize', cols: term.cols, rows: term.rows}));
    });
    ro.observe(host.current!);
    return () => { ro.disconnect(); input.dispose(); ws.close(); term.dispose(); };
  }, [cwd, gen]);
  return (
    <div className="cd-term-wrap">
      <div className="cd-term" ref={host} />
      {state === 'closed' && <button type="button" className="p-btn p-btn-sm cd-term-new" onClick={() => { setState('connecting'); setGen(g => g + 1); }}>New shell</button>}
    </div>
  );
}

// A lesson to read beside the code: the file rendered as markdown, reread on Refresh after it changes on disk
function Reader({pane}: {pane: CodePane}) {
  const [md, setMd] = useState<string | null>(null), [err, setErr] = useState<string | null>(null), [gen, setGen] = useState(0);
  const path = `${pane.src ?? '~/code'}/${pane.file ?? ''}`;
  useEffect(() => {
    let live = true;
    api<{text: string}>(`/file?path=${encodeURIComponent(path)}`).then(r => { if (live) { setMd(r.text); setErr(null); } }).catch(e => { if (live) setErr(e.message); });
    return () => { live = false; };
  }, [path, gen]);
  return (
    <div className="cd-read">
      <div className="cd-files-head"><span className="p-trunc" title={path}>{pane.file}</span><button type="button" className="cd-link" onClick={() => setGen(g => g + 1)}>Refresh</button></div>
      {err && <p className="p-err cd-err" role="alert">{err}</p>}
      {md !== null && <div className="cd-read-body"><Answer>{md}</Answer></div>}
    </div>
  );
}

/** The file open in a code panel, as text; null when there is none or it cannot be read (a test on the whiteboard reads it). */
export async function codeText(pane: CodePane): Promise<string | null> {
  if (!pane.file) return null;
  try {
    const dir = pane.read ? pane.src ?? '~/code' : (await api<{root: string}>(`/files?dir=${encodeURIComponent(pane.src ?? '~/code')}`)).root;
    return (await api<{text: string}>(`/file?path=${encodeURIComponent(`${dir}/${pane.file}`)}`)).text;
  } catch { return null; }
}

export function Code({pane, set}: {pane: CodePane; set: (p: Partial<CodePane>) => void}) {
  if (pane.read) return <Reader pane={pane} />;
  return <Workbench pane={pane} set={set} />;
}

function Workbench({pane, set}: {pane: CodePane; set: (p: Partial<CodePane>) => void}) {
  const folder = pane.src ?? '~/code';
  const [files, setFiles] = useState<Entry[] | null>(null), [root, setRoot] = useState<string>('');
  const [err, setErr] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null), [saved, setSaved] = useState<string>('');
  const [split, setSplit] = useState(.58);
  const box = useRef<HTMLDivElement>(null);
  const draft = useRef('');
  const mtime = useRef<number | undefined>(undefined);  // the file's mtime when loaded or last saved: a save over a newer file is refused
  const [, bump] = useState(0);  // a re-render per edit, so the unsaved dot follows the draft

  const refresh = () => api<{root: string; files: Entry[]}>(`/files?dir=${encodeURIComponent(folder)}`)
    .then(r => { setFiles(r.files); setRoot(r.root); setErr(null); })
    .catch(e => setErr(e.message === 'Failed to fetch' || /50[24]/.test(e.message) ? 'The code service is not running. In a terminal: cd ~/playground && npm run local:code' : e.message));
  useEffect(() => { refresh(); }, [folder]);  // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!pane.file || !root) { setText(null); return; }
    let live = true;
    api<{text: string; mtime: number}>(`/file?path=${encodeURIComponent(`${root}/${pane.file}`)}`)
      .then(r => { if (live) { setText(r.text); setSaved(r.text); draft.current = r.text; mtime.current = r.mtime; } })
      .catch(e => { if (live) { setText(null); setErr(e.message); } });
    return () => { live = false; };
  }, [pane.file, root]);

  // true once the draft is on disk; a failed save keeps the draft and says why
  const save = async (): Promise<boolean> => {
    if (!pane.file || !root) return false;
    const body = draft.current;
    try {
      const r = await api<{mtime: number}>(`/file?path=${encodeURIComponent(`${root}/${pane.file}`)}`,
        {method: 'PUT', body, headers: mtime.current === undefined ? {} : {'X-Mtime': String(mtime.current)}});
      mtime.current = r.mtime; setSaved(body); setErr(null); return true;
    } catch (e) { setErr(`Not saved: ${(e as Error).message}`); return false; }
  };
  const dirty = text !== null && draft.current !== saved;

  const drag = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    const move = (ev: PointerEvent) => setSplit(Math.min(.85, Math.max(.2, (ev.clientY - r.top) / r.height)));
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
    e.preventDefault();
  };

  return (
    <div className="cd" ref={box}>
      <div className="cd-top" style={{flexBasis: `${split * 100}%`}}>
        <nav className="cd-files" aria-label="Files">
          <div className="cd-files-head"><span className="p-trunc" title={folder}>{folder.split('/').pop()}</span><button type="button" className="cd-link" onClick={refresh}>Refresh</button></div>
          <ul>
            {(files ?? []).map(f => {
              const depth = f.path.split('/').length - 1, name = f.path.split('/').pop();
              return <li key={f.path}>{f.dir
                ? <span className="cd-dir" style={{paddingLeft: 8 + depth * 10}}>{name}/</span>
                : <button type="button" className="cd-file" aria-current={pane.file === f.path || undefined} style={{paddingLeft: 8 + depth * 10}}
                    onClick={async () => { if (dirty && !await save()) return; set({file: f.path}); }}>{name}</button>}</li>;
            })}
          </ul>
        </nav>
        <div className="cd-main">
          <div className="cd-tab">{pane.file ? <><span className="p-trunc">{pane.file}</span>{dirty ? <span className="cd-dot" aria-label="Unsaved" title="Unsaved: Cmd+S saves" /> : <span className="cd-saved">Saved</span>}</> : <span className="p-muted">Pick a file</span>}</div>
          {err && <p className="p-err cd-err" role="alert">{err}</p>}
          {text !== null && <Editor key={pane.file} text={text} onChange={s => { draft.current = s; bump(x => x + 1); }} onSave={save} />}
        </div>
      </div>
      <div className="cd-gutter" role="separator" aria-orientation="horizontal" aria-label="Resize editor and terminal" onPointerDown={drag} />
      <div className="cd-bottom">{root && <Term cwd={root} />}</div>
    </div>
  );
}
