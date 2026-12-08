// 설정 창 ↔ 앱
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("cfg", {
  get: () => ipcRenderer.invoke("get-settings"),
  set: patch => ipcRenderer.send("set-settings", patch),
  reset: () => ipcRenderer.send("reset-settings"),
  autoStart: on => ipcRenderer.send("set-autostart", on),
  visible: on => ipcRenderer.send("set-visible", on),
  resetCode: () => ipcRenderer.send("reset-code"),
  testBubble: () => ipcRenderer.send("test-bubble")
});
