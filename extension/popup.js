// The popup: the one place the person pairs, allows a site, pauses, stops, and reads the log of what Playground did.
// Every word that came from a page or the companion is set as text, never as markup.
import {DEFAULT_PORT} from './protocol.js';

const main = document.getElementById('main'), pill = document.getElementById('pill');
const ask = m => chrome.runtime.sendMessage(m);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter(k => k !== null && k !== undefined && k !== false));
  return n;
};
const button = (words, on, cls = '') => el('button', {type: 'button', className: cls, textContent: words, onclick: on});

const WHY = {
  'bad-code': 'That is not a pairing code. It is 8 letters and numbers, shown in Playground.',
  'bad-port': 'The port must be a number between 1024 and 65535.',
  unreachable: 'Playground on this computer did not answer. Check that it is running, then try again.',
  'wrong-code': 'That code is wrong or has expired. Get a new one in Playground.',
  'no-code': 'Playground is not showing a code right now. Press "Get a code" there first.',
  'not-playground': 'The program on that port is not Playground. Nothing was connected.',
};
const DID = {open: 'Opened', read: 'Read', read_focused: 'Read your page', list_tabs: 'Listed its tabs', close: 'Closed', stop: 'Stopped', pause: 'Paused', resume: 'Resumed'};
const DID_NOT = {open: 'Did not open', read: 'Did not read', read_focused: 'Did not read your page', list_tabs: 'Did not list its tabs', close: 'Did not close', stop: 'Did not stop'};
const WHY_NOT = {paused: 'paused', blocked: 'a page Playground never reads', graded: 'graded work', bad_address: 'not a web page', needs_permission: 'waiting for you to allow the site', not_ours: 'not one of its tabs', too_many_tabs: 'too many tabs open', bad_request: 'not a command it takes', failed: 'it failed'};

let pairError = '';

function pairForm(stale) {
  const code = el('input', {id: 'code', className: 'code', placeholder: 'ABCD-EFGH', maxLength: 9, autocomplete: 'off', spellcheck: false});
  const port = el('input', {id: 'port', inputMode: 'numeric', value: String(DEFAULT_PORT), autocomplete: 'off'});
  const go = button('Connect', undefined, 'primary');
  go.type = 'submit';
  const form = el('form', {onsubmit: async e => {
    e.preventDefault();
    go.disabled = true; go.textContent = 'Connecting…';
    const r = await ask({t: 'pair', code: code.value, port: port.value});
    pairError = r?.ok ? '' : WHY[r?.why] ?? 'Could not connect. Get a new code in Playground and try again.';
    draw();
  }},
    el('label', {htmlFor: 'code', textContent: 'Pairing code'}), code,
    el('details', {style: 'margin-top:8px'}, el('summary', {className: 'muted', textContent: 'Port'}), el('div', {style: 'margin-top:6px'}, port)),
    el('div', {className: 'acts'}, go),
    pairError ? el('p', {className: 'err', role: 'alert', textContent: pairError}) : null);
  return el('section', {},
    el('h2', {textContent: stale ? 'Connect this browser again' : 'Connect this browser'}),
    el('p', {className: 'muted', style: 'margin-bottom:10px', textContent: `${stale ? 'Playground on this computer no longer recognises this browser. ' : ''}In Playground, open Connections, find Your browser and press Get a code. Type the code here.`}),
    form);
}

async function allowSite(site, origins) {
  // Chrome's own prompt; it only opens from a press like this one
  const granted = await chrome.permissions.request({origins}).catch(() => false);
  if (!granted) await ask({t: 'decline', kind: 'site', site});
  draw();
}

function pendingCards(state, tab) {
  return state.pending.map(p => {
    if (p.kind === 'this') {
      let host = '';
      try { host = tab?.url ? new URL(tab.url).hostname : ''; } catch { /* not a web page */ }
      const web = /^https?:/.test(tab?.url ?? '');
      return el('section', {className: 'ask'},
        el('p', {}, 'Let Playground read the page you are on', host ? ': ' : '', host ? el('strong', {textContent: host}) : null, '?'),
        el('p', {className: 'muted', textContent: web ? 'It reads the words on this one page, once. It does not click or type.' : 'This tab is not a web page, so there is nothing to read.'}),
        el('div', {className: 'acts'},
          web ? button('Read this page', async () => { await ask({t: 'grant-this', tabId: tab.id}); draw(); }, 'primary') : null,
          button('No', async () => { await ask({t: 'decline', kind: 'this'}); draw(); })));
    }
    return el('section', {className: 'ask'},
      el('p', {}, 'Let Playground read ', el('strong', {textContent: p.site}), '?'),
      el('p', {className: 'muted', textContent: 'It opens pages there in its own background tabs and reads them. It does not click, type or submit. You can remove this at any time.'}),
      el('div', {className: 'acts'},
        button('Allow', () => allowSite(p.site, [`https://${p.site}/*`, `http://${p.site}/*`]), 'primary'),
        button('Not now', async () => { await ask({t: 'decline', kind: 'site', site: p.site}); draw(); })));
  });
}

function logList(log) {
  if (!log.length) return el('p', {className: 'muted', style: 'margin-top:8px', textContent: 'Nothing yet.'});
  return el('ul', {className: 'log'}, ...log.slice().reverse().map(e => {
    const at = new Date(e.at), bad = e.outcome !== 'ok';
    const words = `${(bad ? DID_NOT : DID)[e.verb] ?? e.verb}${e.where ? ` ${e.where}` : ''} (${[bad && (WHY_NOT[e.outcome] ?? e.outcome), e.note].filter(Boolean).join(': ')})`.replace(' ()', '');
    const span = el('span', {textContent: words});
    if (bad) span.dataset.bad = '';
    return el('li', {}, el('time', {textContent: `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`}), span);
  }));
}

async function draw() {
  const state = await ask({t: 'state'});
  const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
  const tone = !state.paired ? '' : state.paused ? 'warn' : state.connected ? 'ok' : '';
  pill.textContent = !state.paired ? 'Not connected' : state.paused ? 'Paused' : state.connected ? 'Connected' : 'Waiting for Playground';
  pill.dataset.tone = tone;
  if (!state.paired || (state.stale && !state.connected)) return main.replaceChildren(pairForm(state.stale));

  const sites = state.sites.length
    ? el('ul', {}, ...state.sites.map(s => el('li', {className: 'row'}, el('span', {className: 'grow', textContent: s}),
      button('Remove', async () => { await chrome.permissions.remove({origins: [`https://${s}/*`, `http://${s}/*`]}).catch(() => false); draw(); }, 'quiet'))))
    : el('p', {className: 'muted', textContent: 'None yet. Playground asks here the first time it needs a site.'});

  main.replaceChildren(
    ...(state.paused ? [] : pendingCards(state, tab)),
    el('section', {},
      el('div', {className: 'row'},
        el('p', {className: 'wrap', textContent: state.paused ? 'Paused. Nothing can be opened or read.' : state.tabs.length ? `Working in ${state.tabs.length} background ${state.tabs.length === 1 ? 'tab' : 'tabs'}.` : state.connected ? 'Ready. No tabs open.' : 'Playground on this computer is not running.'}),
        state.paused ? button('Resume', async () => { await ask({t: 'pause', on: false}); draw(); }, 'primary') : button(state.tabs.length ? 'Stop' : 'Pause', async () => { await ask({t: 'pause', on: true}); draw(); })),
      state.paused ? null : el('p', {className: 'muted', style: 'margin-top:4px', textContent: state.tabs.length ? 'Stop closes its tabs and pauses it until you resume.' : 'Pause keeps it from opening or reading anything.'})),
    el('section', {}, el('h2', {textContent: 'Sites you allowed'}), sites),
    el('section', {}, el('details', {id: 'log'}, el('summary', {textContent: `What Playground did (${state.log.length})`}), logList(state.log))),
    el('section', {}, button('Disconnect this browser', async () => { await ask({t: 'unpair'}); pairError = ''; draw(); }, 'quiet')));
}

draw();
chrome.storage.onChanged.addListener(() => { if (!document.querySelector('input:focus')) draw(); });
