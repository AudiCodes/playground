// The only bridge between the small start window and the app: a handful of named messages, nothing else.
const {contextBridge, ipcRenderer} = require('electron');

const SEND = ['retry', 'show-log'];
const HEAR = ['service', 'mode'];

contextBridge.exposeInMainWorld('desktop', {
  send: (channel, arg) => { if (SEND.includes(channel)) ipcRenderer.send(channel, typeof arg === 'string' ? arg.slice(0, 40) : undefined); },
  on: (channel, f) => { if (HEAR.includes(channel)) ipcRenderer.on(channel, (_e, payload) => f(payload)); },
});
