const path = require('node:path');
const { widgetSettings } = require('../renderer/js/lyricPresentation');

function attachLyricsWidget({ app, mainWindow, BrowserWindow, ipcMain, screen, log }) {
  let widget = null;
  let ready = false;
  let config = widgetSettings();
  let lyrics = null;
  let clock = null;
  const channels = [];
  let shuttingDown = false;
  const preservePreference = () => { shuttingDown = true; };
  app.once('before-quit', preservePreference);
  mainWindow.once('close', preservePreference);

  const send = (channel, value) => {
    if (ready && widget && !widget.isDestroyed()) widget.webContents.send(channel, value);
  };
  const notify = value => {
    if (!mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) mainWindow.webContents.send('lyrics-widget-event', value);
  };
  function on(channel, sender, handler) {
    const listener = (event, payload) => {
      if (event.sender === sender()) handler(payload);
    };
    ipcMain.on(channel, listener);
    channels.push([channel, listener]);
  }
  function pin(win) {
    if (win.isAlwaysOnTop() === config.pinned) return;
    win.setAlwaysOnTop(config.pinned);
    if (config.pinned && process.platform === 'win32' && !win.isAlwaysOnTop()) {
      win.setAlwaysOnTop(true, 'pop-up-menu');
    }
  }
  function closeWidget() {
    const closing = widget;
    widget = null;
    ready = false;
    if (closing && !closing.isDestroyed()) closing.destroy();
  }
  function openWidget() {
    const saved = config.x !== null && config.y !== null;
    const display = saved ? screen.getDisplayNearestPoint({ x: config.x + 100, y: config.y + 30 }) :
      screen.getDisplayMatching(mainWindow.getBounds());
    const area = display.workArea;
    const width = Math.min(800, area.width), height = Math.min(156, area.height);
    const x = Math.round(saved ? Math.max(area.x, Math.min(area.x + area.width - width, config.x)) :
      area.x + (area.width - width) / 2);
    const y = Math.round(saved ? Math.max(area.y, Math.min(area.y + area.height - height, config.y)) :
      area.y + area.height - height - 22);
    const win = widget = new BrowserWindow({
      x, y, width, height, title: 'GlassWave 桌面歌词', frame: false, transparent: true,
      backgroundColor: '#00000000', hasShadow: false, show: false, skipTaskbar: true,
      resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
      webPreferences: { preload: path.join(__dirname, 'lyricsWidgetPreload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
    });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', event => event.preventDefault());
    win.webContents.on('did-finish-load', () => {
      if (widget !== win) return;
      ready = true;
      send('lyrics-widget-options', config);
      send('lyrics-widget-lyrics', lyrics);
      send('lyrics-widget-playback', clock);
      win.showInactive();
      pin(win);
    });
    win.on('moved', () => {
      if (widget !== win) return;
      const [x, y] = win.getPosition();
      if (x !== config.x || y !== config.y) {
        config = { ...config, x, y };
        notify({ type: 'position', x, y });
      }
    });
    win.on('closed', () => {
      if (widget !== win) return;
      closeWidget();
      config = { ...config, enabled: false };
      lyrics = clock = null;
      if (!shuttingDown) notify({ type: 'closed' });
    });
    win.loadFile(path.join(__dirname, '../renderer/lyrics-widget.html')).catch(error => {
      if (widget !== win) return;
      log('Could not load desktop lyrics: ' + error.message);
      win.destroy();
    });
  }

  const mainSender = () => mainWindow.webContents;
  on('lyrics-widget-configure', mainSender, value => {
    config = widgetSettings(value || {});
    if (!config.enabled) {
      closeWidget();
      lyrics = clock = null;
    } else if (!widget) {
      openWidget();
    } else if (ready) {
      pin(widget);
      send('lyrics-widget-options', config);
    }
  });
  on('lyrics-widget-document', mainSender, value => {
    if (!config.enabled) return;
    lyrics = value;
    send('lyrics-widget-lyrics', lyrics);
  });
  on('lyrics-widget-clock', mainSender, value => {
    if (!config.enabled || !Number.isFinite(value?.ms)) return;
    clock = value;
    send('lyrics-widget-playback', clock);
  });
  on('lyrics-widget-action', () => widget?.webContents, action => {
    if (action === 'close') widget.close();
    if (action === 'pin' || action === 'palette') notify({ type: action });
  });
  mainWindow.once('closed', () => {
    closeWidget();
    app.removeListener('before-quit', preservePreference);
    for (const [channel, listener] of channels) ipcMain.removeListener(channel, listener);
  });
}

module.exports = { attachLyricsWidget };
