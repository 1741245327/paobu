const { contextBridge } = require("electron");
contextBridge.exposeInMainWorld("leRun", { desktop: true });
