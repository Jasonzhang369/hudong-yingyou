'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('gameAPI', {
  bootstrap: () => ipcRenderer.invoke('app:bootstrap'),

  save: {
    update: (patch) => ipcRenderer.invoke('save:update', patch),
    progress: (patch) => ipcRenderer.invoke('save:progress', patch),
    appendFlag: (flag) => ipcRenderer.invoke('save:append-flag', flag),
    settings: (settings) => ipcRenderer.invoke('save:settings', settings),
    reset: () => ipcRenderer.invoke('save:reset'),
  },

  toggleFullscreen: () => ipcRenderer.invoke('window:toggle-fullscreen'),
  isFullscreen: () => ipcRenderer.invoke('window:is-fullscreen'),
  requestQuit: (info) => ipcRenderer.invoke('app:request-quit', info),
  quit: () => ipcRenderer.invoke('app:quit'),

  onFullscreenChange: (callback) => {
    const handler = (_event, value) => callback(Boolean(value));
    ipcRenderer.on('window:fullscreen', handler);
    return () => ipcRenderer.removeListener('window:fullscreen', handler);
  },

  onResize: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('window:resized', handler);
    return () => ipcRenderer.removeListener('window:resized', handler);
  },
});
