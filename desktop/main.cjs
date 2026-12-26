// Desktop window. It starts the same local server as `npm start` and shows it in a locked down browser window.
const { app, BrowserWindow, Menu, dialog, session } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

if (!app.requestSingleInstanceLock()) app.quit();
else {
  let window = null;
  let server = null;
  app.on('second-instance', () => {
    if (window) {
      if (window.isMinimized()) window.restore();
      window.focus();
    }
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => {
    server?.close();
  });
  app
    .whenReady()
    .then(async () => {
      Menu.setApplicationMenu(null);
      const { start } = await import(pathToFileURL(path.join(__dirname, '../server/index.js')).href);
      server = await start({ sample: process.argv.includes('--sample'), port: 0 });
      const { origin } = new URL(server.url);
      session.defaultSession.setPermissionRequestHandler((_contents, permission, done) =>
        done(permission === 'clipboard-sanitized-write'),
      );
      // The window can only talk to its own server.
      session.defaultSession.webRequest.onBeforeRequest((details, done) => {
        const own = details.url.startsWith(`${origin}/`) || /^(data|blob|devtools):/.test(details.url);
        done({ cancel: !own });
      });
      window = new BrowserWindow({
        width: 1320,
        height: 860,
        minWidth: 760,
        minHeight: 560,
        show: false,
        backgroundColor: '#080808',
        icon: path.join(__dirname, 'icon.ico'),
        webPreferences: {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          webviewTag: false,
          spellcheck: false,
        },
      });
      window.once('ready-to-show', () => window.show());
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      window.webContents.on('will-navigate', (event, url) => {
        if (new URL(url).origin !== origin) event.preventDefault();
      });
      await window.loadURL(server.url);
    })
    .catch((e) => {
      dialog.showErrorBox(app.getName(), `The tool could not start.\n\n${e.message}`);
      app.quit();
    });
}
