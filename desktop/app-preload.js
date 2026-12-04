// The app window's only link to the shell, and it exists only inside the desktop app: asking to be signed in, and three
// messages about the Browser panel's tabs (which tab shows; a page asked for a new tab; a chat needs a panel opened). Named messages, nothing else.
// The app window's only link to the shell, and it exists only inside the desktop app: asking to be signed in, and two
// messages about the Browser panel's tabs (which tab shows; a page asked for a new tab), and copying the sign-ins of a
// browser on this Mac into the Browser panel (the page names a browser from the list, and hears only how many were
// copied, never a cookie). Named messages, nothing else.
// The page cannot tell the shell which account it belongs to.
const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('pgDesktop', {
  signinCode: () => ipcRenderer.invoke('pg:signin-code'),
  browserActive: id => ipcRenderer.send('pg:browser-active', id),
  onBrowserNeed: cb => { const on = () => cb(); ipcRenderer.on('pg:browser-need', on); return () => ipcRenderer.removeListener('pg:browser-need', on); },
  signIns: {browsers: () => ipcRenderer.invoke('pg:signins-browsers'), import: id => ipcRenderer.invoke('pg:signins-import', id)},
  onBrowserOpen: cb => { const on = (_e, m) => cb(m); ipcRenderer.on('pg:browser-open', on); return () => ipcRenderer.removeListener('pg:browser-open', on); },
});
