// Draws the app icon (a plain "P" on the app's accent colour) to assets/icon.png. Run with: npm run icon
const {app, BrowserWindow} = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const html = `<!doctype html><html><body style="margin:0;background:transparent"><div style="position:absolute;left:100px;top:100px;width:824px;height:824px;border-radius:186px;background:linear-gradient(160deg, oklch(0.60 0.19 280), oklch(0.47 0.19 280));display:grid;place-items:center;box-shadow:inset 0 0 0 2px rgba(255,255,255,.08)"><span style="font:700 520px/1 -apple-system, 'SF Pro Display', system-ui, sans-serif;color:#fff;letter-spacing:-0.02em;transform:translate(8px,-6px)">P</span></div></body></html>`;

app.dock?.hide();
app.whenReady().then(async () => {
  const w = new BrowserWindow({width: 1024, height: 1024, show: false, frame: false, transparent: true, webPreferences: {offscreen: true, sandbox: true, contextIsolation: true}});
  await w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  await new Promise(r => setTimeout(r, 400));
  const img = await w.webContents.capturePage();
  const out = path.join(__dirname, '..', 'assets', 'icon.png');
  fs.writeFileSync(out, img.resize({width: 1024, height: 1024}).toPNG());
  console.log('wrote', out, img.getSize());
  app.quit();
});
