// 햄찌 데스크톱 펫 (Electron) v1.1 — 설정 창 추가
// 투명하고 테두리 없는 창을 작업표시줄 바로 위에 깔고, 그 안에서 펫이 걸어다님
const { app, BrowserWindow, screen, ipcMain, Tray, Menu, shell, nativeImage } = require("electron");
const path = require("path");
const fs = require("fs");

const DEFAULT_SITE = "https://hamster-web-pied.vercel.app";
let site = DEFAULT_SITE;   // config.json 이 없거나 예시 주소 그대로여도 동작하게
try { const c = JSON.parse(fs.readFileSync(path.join(__dirname, "config.json"), "utf8")); if (/^https?:\/\/[a-z0-9.-]+$/i.test(String(c.site || "").replace(/\/$/, ""))) site = c.site; } catch (e) { }
const SITE = site.replace(/\/$/, "");
const PET_URL = SITE + "/pet.html";

/* ---------- 설정 (내 PC에 저장: %APPDATA%/햄찌 데스크톱 펫/settings.json) ---------- */
const DEFAULTS = {
  size: 84,            // 펫 크기(px) 48~160
  speed: "normal",     // slow | normal | fast
  bubble: "some",      // off | some | often
  mode: "walk",        // walk(돌아다니기) | stay(한 자리)
  stayPos: "right",    // left | center | right
  opacity: 100,        // 40~100 (%)
  clickThrough: false, // true면 펫도 클릭 안 됨 (완전 장식 모드)
  onTop: true,
  display: "primary"   // 모니터 id 또는 primary
};
const SET_FILE = () => path.join(app.getPath("userData"), "settings.json");
let S = { ...DEFAULTS };
function loadSettings() { try { S = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(SET_FILE(), "utf8")) }; } catch (e) { S = { ...DEFAULTS }; } }
function saveSettings() { try { fs.writeFileSync(SET_FILE(), JSON.stringify(S, null, 2)); } catch (e) { console.error(e); } }

let win, setWin, tray;

if (!app.requestSingleInstanceLock()) app.quit();   // 두 번 실행 방지

const bandHeight = () => Math.round(S.size * 1.5 + 80);   // 펫 크기 + 말풍선 자리
function targetDisplay() {
  const all = screen.getAllDisplays();
  return all.find(d => String(d.id) === String(S.display)) || screen.getPrimaryDisplay();
}
function placeWindow() {
  if (!win) return;
  const wa = targetDisplay().workArea, H = bandHeight();  // 작업표시줄을 뺀 영역 맨 아래
  win.setBounds({ x: wa.x, y: wa.y + wa.height - H, width: wa.width, height: H });
}
function applySettings() {
  if (!win) return;
  placeWindow();
  win.setAlwaysOnTop(!!S.onTop, "floating");
  win.setIgnoreMouseEvents(true, { forward: true });
  win.webContents.send("settings", S);
  refreshTray();
}

function createWindow() {
  win = new BrowserWindow({
    width: 800, height: bandHeight(), transparent: true, frame: false, resizable: false, movable: false,
    alwaysOnTop: !!S.onTop, skipTaskbar: true, hasShadow: false, focusable: true, show: false,
    backgroundColor: "#00000000",
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false }
  });
  placeWindow();
  win.setAlwaysOnTop(!!S.onTop, "floating");
  win.setIgnoreMouseEvents(true, { forward: true });  // 기본은 클릭 통과
  win.loadURL(PET_URL);
  win.once("ready-to-show", () => win.showInactive());
  win.webContents.on("did-finish-load", () => win.webContents.send("settings", S));
  win.webContents.on("did-fail-load", () => {         // 인터넷 끊기면 안내 → 30초마다 재시도
    win.loadFile(path.join(__dirname, "offline.html"));
    setTimeout(() => win && win.loadURL(PET_URL), 30000);
  });
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: "deny" }; });
  for (const ev of ["display-metrics-changed", "display-added", "display-removed"]) screen.on(ev, placeWindow);
}

function openSettings() {
  if (setWin && !setWin.isDestroyed()) { setWin.show(); setWin.focus(); return; }
  setWin = new BrowserWindow({
    width: 420, height: 760, resizable: false, minimizable: false, maximizable: false, title: "햄찌 데스크톱 펫 설정",
    icon: path.join(__dirname, "icon.png"), autoHideMenuBar: true, backgroundColor: "#ffe3d3",
    webPreferences: { preload: path.join(__dirname, "settingsPreload.js"), contextIsolation: true, nodeIntegration: false }
  });
  setWin.setMenu(null);
  setWin.loadFile(path.join(__dirname, "settings.html"));
}

function toggleShow() { win.isVisible() ? win.hide() : win.showInactive(); refreshTray(); }
function menuTemplate() {
  return [
    { label: "⚙️ 설정", click: openSettings },
    { label: "🐹 게임 열기", click: () => shell.openExternal(SITE) },
    { label: win && win.isVisible() ? "펫 숨기기" : "펫 보이기", click: toggleShow },
    { type: "separator" },
    { label: "크기 빠르게 바꾸기", submenu: [["작게", 64], ["보통", 84], ["크게", 112], ["아주 크게", 140]].map(([n, px]) =>
      ({ label: n, type: "radio", checked: S.size === px, click: () => { S.size = px; saveSettings(); applySettings(); } })) },
    { label: "한 자리에 가만히", type: "checkbox", checked: S.mode === "stay", click: i => { S.mode = i.checked ? "stay" : "walk"; saveSettings(); applySettings(); } },
    { label: "항상 위에 두기", type: "checkbox", checked: !!S.onTop, click: i => { S.onTop = i.checked; saveSettings(); applySettings(); } },
    { type: "separator" },
    { label: "종료", click: () => app.quit() }
  ];
}
function refreshTray() { if (tray) tray.setContextMenu(Menu.buildFromTemplate(menuTemplate())); }
function createTray() {
  const img = nativeImage.createFromPath(path.join(__dirname, "icon.png")).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setToolTip("햄찌 데스크톱 펫");
  refreshTray();
  tray.on("click", toggleShow);
  tray.on("double-click", openSettings);
}

/* ---------- 펫 화면 ↔ 앱 ---------- */
ipcMain.on("mouse", (_e, over) => win && win.setIgnoreMouseEvents(!(over && !S.clickThrough), { forward: true }));
ipcMain.on("menu", () => Menu.buildFromTemplate(menuTemplate()).popup({ window: win }));
ipcMain.on("open-game", () => shell.openExternal(SITE));
ipcMain.on("open-settings", openSettings);

/* ---------- 설정 창 ↔ 앱 ---------- */
ipcMain.handle("get-settings", () => ({
  settings: S,
  autoStart: app.getLoginItemSettings().openAtLogin,
  visible: win ? win.isVisible() : true,
  version: app.getVersion(),
  displays: screen.getAllDisplays().map((d, i) => ({ id: String(d.id), label: `${i + 1}번 모니터 (${d.size.width}×${d.size.height})${d.id === screen.getPrimaryDisplay().id ? " · 주 모니터" : ""}` }))
}));
ipcMain.on("set-settings", (_e, patch) => { S = { ...S, ...patch }; saveSettings(); applySettings(); });
ipcMain.on("reset-settings", () => { S = { ...DEFAULTS }; saveSettings(); applySettings(); });
ipcMain.on("set-autostart", (_e, on) => app.setLoginItemSettings({ openAtLogin: !!on }));
ipcMain.on("set-visible", (_e, on) => { on ? win.showInactive() : win.hide(); refreshTray(); });
ipcMain.on("reset-code", () => { win.showInactive(); win.webContents.send("reset"); });
ipcMain.on("test-bubble", () => win && win.webContents.send("test-bubble"));

app.whenReady().then(() => { loadSettings(); createWindow(); createTray(); });
app.on("second-instance", () => { win && win.showInactive(); openSettings(); });
app.on("window-all-closed", () => { /* 트레이에 남아 있게 (종료는 트레이 메뉴에서) */ });
