// Builds desktop/dist/Playground.app: the Electron runtime plus a two-line stub that loads main.js from this repo by its
// absolute path. So the app in the Dock always runs the repo's current code; rebuild it only if the repo moves, the icon
// changes, or Electron is updated. Unsigned (ad-hoc signed so it runs on Apple silicon). Run with: npm run app
const {packager} = require('@electron/packager');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const desktop = path.resolve(__dirname, '..');
const stub = path.join(desktop, 'stub'), dist = path.join(desktop, 'dist');
const mainPath = path.join(desktop, 'main.js');

fs.mkdirSync(stub, {recursive: true});
fs.writeFileSync(path.join(stub, 'package.json'), JSON.stringify({name: 'playground-desktop-app', productName: 'Playground', version: require('../package.json').version, main: 'main.js'}, null, 1));
fs.writeFileSync(path.join(stub, 'main.js'), `// Written by scripts/package.js. The app's code lives in the repo, not in this bundle.\nrequire(${JSON.stringify(mainPath)});\n`);

(async () => {
  const [made] = await packager({
    dir: stub, name: 'Playground', platform: 'darwin', arch: 'arm64', out: path.join(dist, '.build'), overwrite: true, prune: false, quiet: true,
    icon: path.join(desktop, 'assets', 'icon.icns'), appBundleId: 'app.useplayground.local-desktop', appCategoryType: 'public.app-category.education',
    electronVersion: require('electron/package.json').version,
    usageDescription: {Microphone: 'Playground uses the microphone for dictation when you hold Option or press Dictate.'},
  });
  const app = path.join(dist, 'Playground.app');
  fs.rmSync(app, {recursive: true, force: true});
  fs.renameSync(path.join(made, 'Playground.app'), app);
  fs.rmSync(path.join(dist, '.build'), {recursive: true, force: true});
  // Apple silicon refuses to run a bundle whose signature no longer matches; an ad-hoc signature needs no identity
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], {stdio: 'inherit'});
  console.log('built', app);
})().catch(e => { console.error(e); process.exit(1); });
