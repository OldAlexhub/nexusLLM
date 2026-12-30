const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("workspace", {
  invoke: (action, data) => ipcRenderer.invoke("workspace", action, data),
  listen: (callback) =>
    ipcRenderer.on("progress", (_, message) => callback(message)),
});
