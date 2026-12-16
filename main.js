const { app, BrowserWindow } = require("electron");
const path = require("path");
const { startServer } = require("./server");
let win;
app.whenReady().then(async () => {
  const url = await startServer();
  win = new BrowserWindow({
    width: 1440, height: 940, minWidth: 1100, minHeight: 720,
    backgroundColor: "#111114",
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false }
  });
  win.loadURL(url);
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
