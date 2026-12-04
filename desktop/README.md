# Playground desktop app (this Mac only)

A desktop window for the local Playground. It is a thin shell: it makes sure the local services are running, then shows
the dev server from this repo. None of the web app is copied or built into it.

## Updates

There is nothing to rebuild. The window loads `http://localhost:5173` from this repo, so a code change or a `git pull`
shows up on Reload (Cmd+R). The app in `dist/` holds only the Electron runtime and a two-line stub that loads
`desktop/main.js` from this repo by its absolute path, so changes to the shell itself take effect the next time the app
starts. Rebuild the app (`npm run app`) only if the repo folder moves, the icon changes, or Electron is updated.

## Run it

    cd ~/playground/desktop
    npm install        # once
    npm start          # from the terminal
    npm run app        # builds dist/Playground.app (unsigned, arm64); open it or drag it to the Dock

`npm run icon` redraws `assets/icon.png` and `assets/icon.icns`. `npm test` runs the unit tests.

## What it starts and stops

On launch it checks three services and starts only the ones that do not answer, from the repo root:

| Service | Up when | Started with |
|---|---|---|
| Local backend (Convex) | `http://127.0.0.1:3210/version` answers with a bare version word | `node_modules/.bin/convex dev --tail-logs always` with `CONVEX_AGENT_MODE=anonymous` |
| App (Vite dev server) | `http://localhost:5173/` serves this app's page (Vite's client, the app's entry, its title) | `node_modules/.bin/vite --port 5173 --strictPort` |
| Claude bridge | `127.0.0.1:8795` refuses a call without its token in the bridge's own words, then lists sessions with the token from `~/.playground-local/bridge.token` | `node local/claude-bridge.mjs`, and its pid is written to `~/.playground-local/bridge.pid` |

"Up" means the service itself answered, not just that the port is taken. If something else holds a port, the app does
not load it and does not start a second copy: the start window says which port is in use. The bridge token is sent only
to something that first answered as the bridge does, and is never logged.

A started service gets a trimmed environment: `PATH`, `HOME`, `USER`, `LOGNAME`, `SHELL`, `LANG`, `LC_ALL`, `LC_CTYPE`,
`TMPDIR`, what the table gives it, and for the bridge `CLAUDE_BIN`, `PG_SITE`, `PLAYGROUND_SESSION_FORK` and
`PLAYGROUND_SESSION_STATELESS` when set. Nothing else from the app's environment reaches a service or its log.

Logs of anything it starts go to `~/.playground-local/desktop-convex.log`, `desktop-vite.log` and `desktop-bridge.log`.
`~/.playground-local` is set to owner-only (0700) and these logs to 0600, since a backend log can hold what a chat said.
On quit it stops only what it started in that run, and removes the bridge pid file only if it still names the process
this run started. A service that was already running is left running. If the app is force-killed, services it started
keep running.

## Your account

This app is for one person on one Mac, so it does not ask who you are. It keeps itself signed in to one account, its
owner, named in `~/.playground-local/desktop-owner.json` (a user id and nothing else).

- Whenever the window is on the app and signed out (first launch, an expired sign-in, cleared storage), the main process
  makes a one-time sign-in code for the owner on the LOCAL backend (`convex/localSignIn.ts`, the same thing
  `npx convex run localSignIn:mint` does), hands it to the page over the window's preload (`app-preload.js`), and the
  page signs in with it, as a session of the app's own. No form, at most three tries a minute.
- The owner is set from the terminal only: `npm run local:owner -- you@playground.test` (in the repo root; `npm run
  local:owner` shows it, `-- --clear` forgets it). Nothing a page sends can set or change it, and the app never writes it.
- With no owner set, the app shows the normal sign-in page. In a dev build it has "Sign in with a code from this Mac":
  `npm run local:signin-code -- you@playground.test` prints a code (and copies it). That same field is how a browser on
  this Mac gets back into a dev account whose random password was never kept.
- "Sign out" in Settings holds until the app is next opened, or until "Sign back in" on the sign-in page.
- Playground menu, "Switch Account…" forgets the owner, signs the window out and shows the sign-in page.

The app and a browser never share a sign-in. Copying a browser's sign-in into the app put two clients on one session,
whose refresh tokens rotate: the second to refresh presented a used token, the backend cancelled the whole chain, and
both were signed out when their hour ran out. There is no "bring my account from the browser" step any more.

### What guards the automatic sign-in

- Codes exist only on the owner's local backend: the provider and every function behind it need `LOCAL_SIGNIN_CODES=1`,
  a `LOCAL_SIGNIN_SECRET`, and both of the deployment's own addresses on this machine. A hosted deployment cannot offer
  them. No public function makes a code; `mint` is internal, so only the terminal (or this app running it) can.
- The app only mints when `.env.local` names a local deployment on a loopback address.
- The app only gives a code to its own window's main frame on `http://localhost:5173`, and only when every program
  listening on that port runs from this repo (`lib/trust.js`, by `lsof`), on each loopback address that answers. If
  something else holds the port, it says why and leaves you the code field.
- A code is kept only as an HMAC under the backend's secret, lasts five minutes, works once and its row is then deleted.
  Wrong tries never lock anyone out: a right code is always accepted. What stops guessing is the code's size (about 49
  bits against a five minute life).
- Residual risk: a program already running as you on this Mac can run the same terminal command the app runs, or read
  the app's profile. This does not add to what it can reach.

## The Browser panel

A Browser panel on a whiteboard is a real browser tab (Chromium, the engine Chrome runs on) with tabs, an address bar that
also searches, and a profile of its own (`persist:web`): sign in to a site once and it stays signed in. It is not your
Google Chrome profile, so Chrome's own logins, bookmarks and extensions are not in it. A link that asks for a new window
opens as a new tab.

A chat on the same whiteboard can read and use the tab that shows (`lib/browser.js`). The shell runs a small server for
that on `127.0.0.1` only, on a random port, with a token made at each launch; both are in
`~/.playground-local/browser.json` (owner-only, removed on quit). The whiteboard's tools (`local/board-tools.mjs`,
`browser_read`, `browser_open`, `browser_click`, `browser_type`) are its only caller. It answers a request only with the
token, its own address as Host and no Origin; it runs no code a caller sends and never types into a password, code or card
field. The panel's whole profile is held to the public web: any request to this Mac or a private network is cancelled,
by name or by the address a name resolves to. What a page says reaches the tutor marked as web content,
not instructions.

Graded work is off limits to these tools (`lib/graded.js`, one rule by address): a quiz, an assignment or an exam page on
Canvas, Moodle, Blackboard, Brightspace and Google Classroom, forms that may be quizzes, and homework sites such as
Gradescope. The shell does not send the tab there, does not read, click or type on such a page even when the learner
opened it, and does not click a link that leads to one or a button that starts or hands in an attempt. While one of the
tool's own calls is moving the tab, a navigation or redirect to graded work is stopped before it loads and the tab stays
where it was; the learner's own browsing is never held to this. The tutor is told to ask for the material to be pasted.

A chat that makes a test (New test) saves what it gathers with `save_source`. For a PDF the shell fetches the file with
the panel's own session (Electron's `net.request`), so a file behind the learner's sign-in opens, and hands back its
bytes: at most 15 MB, and only when the site says it is a PDF and it starts like one. Each redirect is followed by hand
and held to the same public-web and graded-work rules as the first address. The tool reads its words with pdf.js
(`local/pdf-text.mjs`), up to 300 pages and 60,000 characters, and says which pages it kept.

## Window rules

- The window only shows `http://localhost:5173` and the local backend's site (`http://127.0.0.1:3211`). Any other
  web link (`http` or `https` only, not `mailto:`) opens in the default browser, while the app's window is the focused
  one and at most three in any ten seconds; other navigation is blocked. Google sign-in therefore cannot finish inside
  the app; it signs in as its owner instead.
- A page framed inside the app (a video, a paper) cannot move the window or send the browser anywhere, and frames may
  only load web addresses and the browser's inert schemes.
- Context isolation and the sandbox are on, Node integration is off, and there is no webview tag.
- It may be granted the microphone (dictation), the clipboard and fullscreen. Camera, location, notifications and the
  rest are refused. macOS asks once before the microphone is used.
- Size and position are remembered in `~/.playground-local/desktop-state.json`.

## Files

- `main.js`: the main process. `splash.html`, `splash.js`, `splash-preload.js`: the small start window.
- `lib/services.js`, `lib/nav.js`, `lib/state.js`, `lib/owner.js`, `lib/trust.js`: the parts with tests in `test/`.
- `lib/signins.js`: copies the sign-ins (cookies) of a Chromium browser on this Mac into the Browser panel's profile, when
  the page asks through `pgDesktop.signIns`. macOS asks once before the browser's Keychain password is read.
- `app-preload.js`: the app window's one message to the shell. `scripts/`: icon and app bundle.
- `../src/desktop/autoSignIn.ts`: the page's half of signing in with a code. `../scripts/local-owner.mjs` and
  `../scripts/signin-code.mjs`: the two terminal commands.

The checks run the app with `PG_DESKTOP_TEST_DIR` (a folder for its profile and state) and `PG_DESKTOP_TEST` (JSON
settings). Both are ignored unless `PG_DESKTOP_TEST_TOKEN` equals the content of a private (0600) file `test-token` in
that folder, so a stray variable changes nothing. Do not set them for normal use.
