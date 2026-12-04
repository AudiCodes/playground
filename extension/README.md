# Playground: connect your browser

A Manifest V3 extension that lets Playground on this computer read study pages in the browser you already use, signed in as you. It reads. It does not click, type, submit or download.

## Load it (until it is in the Chrome Web Store)

1. In Chrome (or Edge, Brave, Arc, Aside), open `chrome://extensions`.
2. Turn on Developer mode, at the top right.
3. Press Load unpacked and choose this `extension/` folder.
4. In Playground, open Connections, find Your browser and press Get a code.
5. Click the Playground icon in the browser's toolbar and type the code.

## What it asks for

| Permission | Why | Install warning |
|---|---|---|
| `scripting` | Read a page, draw the marker | none |
| `tabGroups` | Keep its tabs in a collapsed "Playground" group | "View and manage your tab groups" |
| `storage` | The pairing, the pause switch, the action log | none |
| `activeTab` | Read "this page" when you click the icon and say yes | none |
| `alarms` | Reconnect when the companion starts later | none |
| `declarativeNetRequestWithHostAccess` | Stop its own tabs from requesting a quiz, a checkout or a bank through a redirect. Only on sites you allowed | none expected; not confirmed against the store's list |
| optional host permissions | One site at a time, in Chrome's own prompt, the first time a site is used | asked per site |

No `debugger`, no `tabs`, no `<all_urls>`.

## What it will not do

Decided in `guards.js`, in the service worker, before any command runs:

- banking, brokerage and payment sites, password managers, account sign-in pages
- checkout and billing paths on any site, pages for writing mail
- graded work: quizzes, assignments and exams on Canvas, Blackboard, Moodle, D2L, and the homework sites
- this computer and private networks
- links that sign out or delete something just by being opened
- any tab it did not open, except the page in front, once, after you press Read this page in the popup

Pause and Stop belong to you. Nothing the companion sends can undo them.

## Files

| File | What it holds |
|---|---|
| `background.js` | The service worker: the socket, the six verbs, the tab group, Pause and Stop |
| `guards.js` | The address rules |
| `protocol.js` | The messages and the handshake, shared with `local/real-browser.mjs` |
| `page.js` | The only code that runs in a page: read it, draw the marker |
| `popup.*` | Pair, allow a site, pause, the action log |

## Tests

```
node --test extension/*.test.mjs     # guards and protocol
node extension/test/e2e.mjs          # the whole flow in a throwaway headless Chromium
```

The end-to-end run needs a Chromium that still takes `--load-extension` (Chrome for Testing or Chromium; set `PG_E2E_CHROME`). Branded Chrome no longer does.
