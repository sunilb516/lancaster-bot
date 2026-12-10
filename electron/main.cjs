// Desktop shell: starts the bot server inside the app and shows the UI in a window.
const { app, BrowserWindow, dialog, shell, screen } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const net = require('node:net');
const http = require('node:http');

const ROOT = path.join(__dirname, '..');

/**
 * Locked variant: a variant .exe carries resources/variant.json (see scripts/build-variant.mjs).
 * From the source folder you can try one with:  npx electron . --variant=variants\my-variant.json
 */
function findVariant() {
  const flag = process.argv.find((a) => a.startsWith('--variant='));
  const file = flag ? path.resolve(flag.slice('--variant='.length)) : app.isPackaged ? path.join(process.resourcesPath, 'variant.json') : null;
  if (!file || !fs.existsSync(file)) return null;
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (v && v.format === 'autoreg-variant') return { file, name: String(v.name || 'Lancaster Helper variant'), slug: String(v.slug || 'variant') };
  } catch {
    /* reported below when the server can't read it either */
  }
  return { file, name: 'Lancaster Helper variant', slug: 'variant' };
}
const VARIANT = findVariant();
const APP_TITLE = VARIANT ? VARIANT.name : 'Lancaster Helper';
if (VARIANT) {
  // its own data folder (and single-instance lock), apart from the main app and other variants
  app.setName(VARIANT.name);
  // the folder carries only its own name; exes built earlier used "Lancaster Helper - <slug>" - keep using that one if it's there
  const appData = app.getPath('appData');
  const older = path.join(appData, `Lancaster Helper - ${VARIANT.slug}`);
  const own = path.join(appData, VARIANT.name.replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ').trim().replace(/[. ]+$/, '') || VARIANT.slug);
  app.setPath('userData', fs.existsSync(older) && !fs.existsSync(own) ? older : own);
}

function freePort(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(freePort(port + 1)));
    s.listen(port, '127.0.0.1', () => s.close(() => resolve(port)));
  });
}

function waitForServer(port, ms = 20000) {
  const end = Date.now() + ms;
  return new Promise((resolve, reject) => {
    const tryOnce = () => {
      http
        .get({ host: '127.0.0.1', port, path: '/api/catalog' }, (res) => {
          res.resume();
          resolve();
        })
        .on('error', () => (Date.now() > end ? reject(new Error('Bot server did not start')) : setTimeout(tryOnce, 200)));
    };
    tryOnce();
  });
}

/**
 * Floating "Live run" window: always on top, so it stays above the automation browser.
 * The shell listens to the bot's live events: it appears when a run starts (without taking focus)
 * and hides a few seconds after the last run ends. Closing it hides it for the rest of that batch;
 * "Show live panel" in the app brings it back.
 */
function livePanel(port, icon) {
  let panel = null;
  let quitting = false;
  let hideTimer = null;
  let dismissed = null; // batch id the user closed the panel for
  const running = new Map(); // "batch:run" -> batch id

  app.on('before-quit', () => (quitting = true));

  const ensure = () => {
    if (panel && !panel.isDestroyed()) return panel;
    const { workArea } = screen.getPrimaryDisplay();
    const w = 400;
    const h = Math.min(720, workArea.height - 32);
    panel = new BrowserWindow({
      width: w,
      height: h,
      minWidth: 320,
      minHeight: 220,
      x: workArea.x + workArea.width - w - 16,
      y: workArea.y + workArea.height - h - 16,
      show: false,
      title: `Live run - ${APP_TITLE}`,
      icon,
      alwaysOnTop: true,
      maximizable: false,
      fullscreenable: false,
      autoHideMenuBar: true,
      webPreferences: { contextIsolation: true, nodeIntegration: false },
    });
    panel.setAlwaysOnTop(true, 'screen-saver'); // above normal windows, including the automation browser
    panel.loadURL(`http://localhost:${port}/?panel=1`);
    panel.on('page-title-updated', (e) => e.preventDefault());
    panel.on('close', (e) => {
      if (quitting) return;
      e.preventDefault();
      panel.hide();
      dismissed = [...running.values()][0] ?? dismissed;
    });
    return panel;
  };

  const show = () => {
    clearTimeout(hideTimer);
    const p = ensure();
    if (!p.isVisible()) p.showInactive(); // don't steal focus from the browser being automated
    p.setAlwaysOnTop(true, 'screen-saver');
  };

  const onEvent = (type, data) => {
    if (type === 'ui' && data.showLive) {
      dismissed = null;
      show();
      if (data.attention) {
        // the bot handed a run over to you: pop the panel up and flash it, but leave the
        // keyboard/mouse focus where it is so you can work in the browser straight away
        panel.moveTop();
        panel.flashFrame(true);
        setTimeout(() => panel && !panel.isDestroyed() && panel.flashFrame(false), 6000);
      } else panel.focus();
      return;
    }
    if (type === 'ui' && data.hideLive) {
      // a batch ended because of you (last run marked done / failed, or Stop): close the window now
      for (const [k, b] of running) if (b === data.batchId) running.delete(k);
      if (!running.size && panel && !panel.isDestroyed()) {
        clearTimeout(hideTimer);
        panel.hide();
      }
      return;
    }
    if (type !== 'live') return;
    const key = `${data.batchId}:${data.run.index}`;
    if (data.run.status === 'running') running.set(key, data.batchId);
    else running.delete(key);
    if (running.size) {
      if (![...running.values()].every((b) => b === dismissed)) show();
    } else if (panel && !panel.isDestroyed() && panel.isVisible()) {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => !running.size && panel && !panel.isDestroyed() && panel.hide(), 9000); // let the result be read first
    }
  };

  // Server-Sent Events from the bot server (reconnects if the stream drops)
  const connect = () => {
    http
      .get({ host: '127.0.0.1', port, path: '/api/events' }, (res) => {
        res.setEncoding('utf8');
        let buf = '';
        res.on('data', (chunk) => {
          buf += chunk;
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, i);
            buf = buf.slice(i + 2);
            const type = /^event: (.*)$/m.exec(block)?.[1];
            const data = /^data: (.*)$/m.exec(block)?.[1];
            if (!type || !data) continue;
            try {
              onEvent(type, JSON.parse(data));
            } catch {
              /* ignore a malformed event */
            }
          }
        });
        res.on('end', () => !quitting && setTimeout(connect, 1000));
      })
      .on('error', () => !quitting && setTimeout(connect, 1000));
  };
  connect();
}

let mainWin = null;
if (!app.requestSingleInstanceLock()) app.quit();

app.whenReady().then(async () => {
  try {
    const port = await freePort(4400);
    process.env.PORT = String(port);
    process.env.AUTOREG_DATA = path.join(app.getPath('userData'), 'data');
    process.env.AUTOREG_PUBLIC = path.join(ROOT, 'public');
    process.env.AUTOREG_INJECT = path.join(ROOT, 'dist', 'inject.js');
    process.env.AUTOREG_VERSION = app.getVersion();
    process.env.AUTOREG_ROOT = ROOT; // where the Variants screen looks for the build tools
    if (VARIANT) process.env.AUTOREG_VARIANT = VARIANT.file;
    require(path.join(ROOT, 'dist', 'server.cjs'));
    await waitForServer(port);

    const icon = path.join(ROOT, 'public', process.platform === 'win32' ? 'favicon.ico' : 'icon.png');
    livePanel(port, icon);
    const win = (mainWin = new BrowserWindow({
      width: 1500,
      height: 950,
      title: APP_TITLE,
      icon,
      autoHideMenuBar: true,
      webPreferences: { contextIsolation: true, nodeIntegration: false },
    }));
    // screenshots etc. open in their own window; anything off-app goes to the default browser
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith(`http://localhost:${port}`)) return { action: 'allow' };
      shell.openExternal(url);
      return { action: 'deny' };
    });
    // Exports are saved by the app itself into the export folder. Any other download is
    // saved straight to Downloads: no "Save as" window (it can open off-screen on two monitors).
    win.webContents.session.on('will-download', (_e, item) => {
      const dir = app.getPath('downloads');
      const ext = path.extname(item.getFilename());
      const base = path.basename(item.getFilename(), ext) || 'download';
      let file = path.join(dir, base + ext);
      for (let i = 2; fs.existsSync(file); i++) file = path.join(dir, `${base} (${i})${ext}`);
      item.setSavePath(file);
    });
    win.on('closed', () => app.quit()); // closing the main window also closes the live panel
    // ?shell=desktop: the live panel is its own always-on-top window here, not inside the app
    await win.loadURL(`http://localhost:${port}/?shell=desktop`);
  } catch (e) {
    dialog.showErrorBox(`${APP_TITLE} failed to start`, String(e && e.stack ? e.stack : e));
    app.quit();
  }
});

app.on('second-instance', () => {
  const w = mainWin;
  if (w) {
    if (w.isMinimized()) w.restore();
    w.focus();
  }
});

app.on('window-all-closed', () => app.quit());
