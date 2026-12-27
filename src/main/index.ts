import { app, BrowserWindow, session } from 'electron';
import path from 'path';
import { libraryStore } from './store';
import { faceStore } from './faceStore';
import { albumStore } from './albumStore';
import { tagStore } from './tagStore';
import { initThumbsDir } from './thumbnails';
import { installSuvaduProtocolHandler, registerSuvaduScheme } from './protocol';
import { registerIpcHandlers } from './ipc';

let mainWindow: BrowserWindow | null = null;

// Must be called BEFORE app 'ready'
registerSuvaduScheme();

function createWindow(): void {
  const iconPath = path.join(app.getAppPath(), 'build', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 920,
    minHeight: 600,
    title: 'Suvadu — Photo Viewer',
    icon: iconPath,
    backgroundColor: '#09090b',
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#18181b',
      symbolColor: '#e4e4e7',
      height: 40,
    },
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      sandbox: true,
      devTools: !app.isPackaged,
    },
  });

  if (app.isPackaged) {
    mainWindow.removeMenu();
    mainWindow.webContents.on('devtools-opened', () => {
      mainWindow?.webContents.closeDevTools();
    });
    mainWindow.webContents.on('before-input-event', (event, input) => {
      const key = (input.key || '').toLowerCase();
      if (
        input.key === 'F12' ||
        (input.control && input.shift && (key === 'i' || key === 'j' || key === 'c')) ||
        (input.control && key === 'u')
      ) {
        event.preventDefault();
      }
    });
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  // Prevent accidental navigation away from the app (e.g. when dropping files)
  mainWindow.webContents.on('will-navigate', (e) => {
    e.preventDefault();
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    void mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  // Set an identifying User-Agent for OpenStreetMap tiles (required by OSM tile usage policy)
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['https://tile.openstreetmap.org/*'] },
    (details, callback) => {
      details.requestHeaders['User-Agent'] = 'SuvaduPhotoViewer/2.0 (desktop)';
      callback({ requestHeaders: details.requestHeaders });
    }
  );

  libraryStore.init();
  faceStore.init();
  albumStore.init();
  tagStore.init();
  initThumbsDir();
  installSuvaduProtocolHandler();
  registerIpcHandlers(() => mainWindow);
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('before-quit', () => {
  libraryStore.flushSave();
  faceStore.flushSave();
  tagStore.flushSave();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
