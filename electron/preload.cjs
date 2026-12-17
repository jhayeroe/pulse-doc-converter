const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('pulse', {
  openWord: () => ipcRenderer.invoke('dialog:open-word'),
  openImage: () => ipcRenderer.invoke('dialog:open-image'),
  filePathForDrop: file => webUtils.getPathForFile(file),
  saveClipboard: extension => ipcRenderer.invoke('dialog:save-clipboard', extension),
  convertWord: filePath => ipcRenderer.invoke('convert:word-to-pdf', filePath),
  readBytes: filePath => ipcRenderer.invoke('file:read-bytes', filePath),
  saveJpgPages: (filePath, pages) => ipcRenderer.invoke('file:save-jpg-pages', filePath, pages),
  saveBytes: (filePath, bytes) => ipcRenderer.invoke('file:save-bytes', filePath, bytes),
  copyPdf: (tempPath, outputPath) => ipcRenderer.invoke('file:copy-pdf', tempPath, outputPath),
  openFolder: filePath => ipcRenderer.invoke('file:open-folder', filePath),
  cleanupTemp: filePath => ipcRenderer.invoke('file:cleanup-temp', filePath)
});
