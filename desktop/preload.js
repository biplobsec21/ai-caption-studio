const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  tools: () => ipcRenderer.invoke('tools'),
  pickVideo: () => ipcRenderer.invoke('pick-video'),
  openVideo: file => ipcRenderer.invoke('open-video', file),
  pathForFile: f => webUtils.getPathForFile(f),           // drag & drop
  transcribe: (file, opts) => ipcRenderer.invoke('transcribe', file, opts),
  saveProject: (file, project) => ipcRenderer.invoke('save-project', file, project),
  pickOutput: file => ipcRenderer.invoke('pick-output', file),
  exportVideo: (file, out, project) => ipcRenderer.invoke('export', file, out, project),
  cancel: () => ipcRenderer.invoke('cancel'),
  reveal: file => ipcRenderer.invoke('reveal', file),
  openFile: file => ipcRenderer.invoke('open-file', file),
  onProgress: cb => ipcRenderer.on('progress', (_e, p) => cb(p)),
  onMenu: cb => ipcRenderer.on('menu', (_e, cmd) => cb(cmd)),
  chooseWorkspace: () => ipcRenderer.invoke('choose-workspace'),
  modelList: () => ipcRenderer.invoke('model-list'),
  downloadModel: name => ipcRenderer.invoke('download-model', name),
  cancelDownload: name => ipcRenderer.invoke('cancel-download', name),
  onDownload: cb => ipcRenderer.on('download', (_e, d) => cb(d)),
});
