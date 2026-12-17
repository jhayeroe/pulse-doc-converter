const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');
const { spawn } = require('node:child_process');

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 920,
    minHeight: 680,
    backgroundColor: '#f4f6f8',
    title: 'Pulse Doc Converter',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  if (app.isPackaged) {
    mainWindow.loadFile(path.join(__dirname, '../renderer-dist/index.html'));
  } else {
    mainWindow.loadURL('http://127.0.0.1:5173');
  }
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

app.whenReady().then(() => {
  ipcMain.handle('dialog:open-word', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openFile'],
      filters: [{ name: 'Word documents', extensions: ['doc', 'docx'] }]
    });
    return result.canceled ? null : result.filePaths[0];
  });

  ipcMain.handle('dialog:open-image', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] }]
    });
    return result.canceled ? null : result.filePaths[0];
  });

  ipcMain.handle('dialog:save-clipboard', async (_event, extension) => {
    const result = await dialog.showSaveDialog(mainWindow, {
      defaultPath: path.join(os.homedir(), `Pulse-clipboard.${extension}`),
      filters: [{ name: extension.toUpperCase(), extensions: [extension] }]
    });
    return result.canceled ? null : result.filePath;
  });

  ipcMain.handle('convert:word-to-pdf', async (_event, sourcePath) => {
    if (!['.doc', '.docx'].includes(path.extname(sourcePath).toLowerCase())) {
      throw new Error('Pumili ng Word document na .doc o .docx.');
    }
    const outputPath = path.join(path.dirname(sourcePath), `${path.parse(sourcePath).name}.pdf`);
    const tempPath = path.join(app.getPath('temp'), `pulse-doc-${Date.now()}-${Math.random().toString(16).slice(2)}.pdf`);
    const scriptPath = app.isPackaged
      ? path.join(process.resourcesPath, 'app.asar.unpacked', 'scripts', 'word-to-pdf.ps1')
      : path.join(__dirname, '../scripts/word-to-pdf.ps1');
    await runPowerShell(scriptPath, sourcePath, tempPath);
    return { tempPath, outputPath };
  });

  ipcMain.handle('file:read-bytes', async (_event, filePath) => {
    const buffer = await fs.readFile(filePath);
    return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  });

  ipcMain.handle('file:save-jpg-pages', async (_event, outputPath, pages) => {
    if (!Array.isArray(pages) || pages.length === 0) throw new Error('Walang JPG page na ma-save.');
    const parsed = path.parse(outputPath);
    const targets = pages.map((_page, i) => path.join(parsed.dir, `${parsed.name}_${i + 1}.jpg`));
    if (!await confirmReplace(targets)) return null;
    const saved = [];
    for (let i = 0; i < pages.length; i++) {
      const target = targets[i];
      const bytes = Buffer.from(pages[i], 'base64');
      await fs.writeFile(target, bytes);
      saved.push(target);
    }
    return saved;
  });

  ipcMain.handle('file:save-bytes', async (_event, targetPath, base64) => {
    if (!await confirmReplace([targetPath])) return null;
    await fs.writeFile(targetPath, Buffer.from(base64, 'base64'));
    return targetPath;
  });

  ipcMain.handle('file:copy-pdf', async (_event, tempPath, outputPath) => {
    if (!await confirmReplace([outputPath])) return null;
    await fs.copyFile(tempPath, outputPath);
    return outputPath;
  });

  ipcMain.handle('file:open-folder', async (_event, filePath) => {
    await shell.showItemInFolder(filePath);
  });

  ipcMain.handle('file:cleanup-temp', async (_event, filePath) => {
    if (filePath && path.dirname(filePath) === app.getPath('temp')) await fs.rm(filePath, { force: true });
  });

  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

async function confirmReplace(paths) {
  const existing = [];
  for (const filePath of paths) {
    try { await fs.access(filePath); existing.push(path.basename(filePath)); } catch {}
  }
  if (existing.length === 0) return true;
  const label = existing.length === 1 ? `“${existing[0]}”` : `${existing.length} output files`;
  const result = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    title: 'Output already exists',
    message: `${label} already exist in this folder. Replace them?`,
    buttons: ['Replace', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
    noLink: true
  });
  return result.response === 0;
}

function runPowerShell(scriptPath, inputPath, outputPath) {
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath,
      '-InputPath', inputPath, '-OutputPath', outputPath
    ], { windowsHide: true });
    let stderr = '';
    child.stderr.on('data', chunk => { stderr += chunk.toString(); });
    child.on('error', () => reject(new Error('Hindi mahanap ang PowerShell. Kailangan ng Windows 10/11.')));
    child.on('close', async code => {
      if (code === 0) return resolve();
      await fs.rm(outputPath, { force: true }).catch(() => {});
      reject(new Error(stderr.trim() || 'Hindi nakapag-export ng PDF. Siguraduhing naka-install at gumagana ang Microsoft Word.'));
    });
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
