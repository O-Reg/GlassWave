const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lyricsWidgetAPI', {
  onOptions: callback => { ipcRenderer.on('lyrics-widget-options', (_, data) => callback(data)); },
  onLyrics: callback => { ipcRenderer.on('lyrics-widget-lyrics', (_, data) => callback(data)); },
  onPlayback: callback => { ipcRenderer.on('lyrics-widget-playback', (_, data) => callback(data)); },
  action: name => ipcRenderer.send('lyrics-widget-action', name)
});
