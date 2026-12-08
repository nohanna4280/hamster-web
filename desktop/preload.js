// 웹 페이지(pet.html)와 데스크톱 앱 사이의 안전한 통로
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("desk", {
  mouse: over => ipcRenderer.send("mouse", !!over),   // 펫 위에 마우스가 있을 때만 클릭 받기
  menu: () => ipcRenderer.send("menu"),
  openGame: () => ipcRenderer.send("open-game"),
  onReset: cb => ipcRenderer.on("reset", () => cb()),
  onSize: cb => ipcRenderer.on("size", (_e, px) => cb(px))
});
