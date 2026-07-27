const { app, BrowserWindow } = require('electron');
const path = require('path');
const { spawn } = require('child_process');

let mainWindow;
let pyBridgeProcess;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    title: '산불통합상황도 & LoRa GPS 실시간 관제 시스템',
    icon: path.join(__dirname, 'app_icon.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function startPythonBackend() {
  const bridgeScript = path.join(__dirname, 'meshtastic_bridge.py');
  
  try {
    pyBridgeProcess = spawn('python', [bridgeScript]);
    pyBridgeProcess.stdout.on('data', (data) => {
      console.log(`[Python Bridge] ${data}`);
    });
    pyBridgeProcess.stderr.on('data', (data) => {
      console.error(`[Python Bridge Error] ${data}`);
    });
  } catch (err) {
    console.error('Failed to spawn Python bridge process:', err);
  }
}

app.whenReady().then(() => {
  startPythonBackend();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (pyBridgeProcess) {
    try { pyBridgeProcess.kill(); } catch(e) {}
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
