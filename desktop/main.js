// 햄찌 데스크톱 펫 (Electron)
// 투명하고 테두리 없는 창을 작업표시줄 바로 위에 깔고, 그 안에서 펫이 걸어다님
const { app, BrowserWindow, screen, ipcMain, Tray, Menu, shell, nativeImage } = require("electron");
const path = require("path");
const fs = require("fs");

const { site } = JSON.parse(fs.readFileSync(path.join(__dirname, "config.json"), "utf8"));
const SITE = site.replace(/\/$/, "");
const PET_URL = SITE + "/pet.html";
const H = 190;                                  // 펫이 다닐 띠의 높이(px)
const SIZES = { "작게": 64, "보통": 84, "크게": 112 };

let win, tray, onTop = true;

if (!app.requestSingleInstanceLock()) app.quit();   // 두 번 실행 방지

function placeWindow() {
  const wa = screen.getPrimaryDisplay().workArea;  // 작업표시줄을 뺀 영역 → 그 맨 아래에 붙임
  win.setBounds({ x: wa.x, y: wa.y + wa.height - H, width: wa.width, height: H });
}

function createWindow() {
  win = new BrowserWindow({
    width: 800, height: H, transparent: true, frame: false, resizable: false, movable: false,
    alwaysOnTop: true, skipTaskbar: true, hasShadow: false, focusable: true, show: false,
    backgroundColor: "#00000000",
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false }
  });
  placeWindow();
  win.setAlwaysOnTop(true, "floating");
  win.setIgnoreMouseEvents(true, { forward: true }); // 기본은 클릭 통과
  win.loadURL(PET_URL);
  win.once("ready-to-show", () => win.showInactive());
  win.webContents.on("did-fail-load", () => {        // 인터넷 끊기면 안내 → 30초마다 재시도
    win.loadFile(path.join(__dirname, "offline.html"));
    setTimeout(() => win && win.loadURL(PET_URL), 30000);
  });
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: "deny" }; });
  screen.on("display-metrics-changed", placeWindow);
  screen.on("display-added", placeWindow);
  screen.on("display-removed", placeWindow);
}

function menuTemplate() {
  return [
    { label: "🐹 게임 열기", click: () => shell.openExternal(SITE) },
    { label: win.isVisible() ? "펫 숨기기" : "펫 보이기", click: () => (win.isVisible() ? win.hide() : win.showInactive()) },
    { label: "크기", submenu: Object.entries(SIZES).map(([n, px]) => ({ label: n, click: () => win.webContents.send("size", px) })) },
    { label: "항상 위에 두기", type: "checkbox", checked: onTop, click: i => { onTop = i.checked; win.setAlwaysOnTop(onTop, "floating"); } },
    { label: "컴퓨터 켤 때 자동 실행", type: "checkbox", checked: app.getLoginItemSettings().openAtLogin,
      click: i => app.setLoginItemSettings({ openAtLogin: i.checked }) },
    { label: "연결 코드 다시 입력", click: () => { win.showInactive(); win.webContents.send("reset"); } },
    { type: "separator" },
    { label: "종료", click: () => app.quit() }
  ];
}

function createTray() {
  const img = nativeImage.createFromPath(path.join(__dirname, "icon.png")).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setToolTip("햄찌 데스크톱 펫");
  const refresh = () => tray.setContextMenu(Menu.buildFromTemplate(menuTemplate()));
  refresh();
  tray.on("click", () => { win.isVisible() ? win.hide() : win.showInactive(); refresh(); });
  tray.on("right-click", refresh);
}

ipcMain.on("mouse", (_e, over) => win && win.setIgnoreMouseEvents(!over, { forward: true }));
ipcMain.on("menu", () => Menu.buildFromTemplate(menuTemplate()).popup({ window: win }));
ipcMain.on("open-game", () => shell.openExternal(SITE));

app.whenReady().then(() => { createWindow(); createTray(); });
app.on("second-instance", () => win && win.showInactive());
app.on("window-all-closed", () => app.quit());
