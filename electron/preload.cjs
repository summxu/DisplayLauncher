const { contextBridge, ipcRenderer } = require("electron")
const desktop = {
  quit: () => ipcRenderer.send("quit"),
  login(platform, callback) {
    const listener = (_, source, state) => { if (source === platform) callback(state) }
    ipcRenderer.on("login-state", listener)
    ipcRenderer.send("login", platform)
    return () => {
      ipcRenderer.removeListener("login-state", listener)
      ipcRenderer.send("cancel-login")
    }
  },
  officialLogin: () => ipcRenderer.send("official-login"),
  account: (platform) => ipcRenderer.invoke("account", platform),
  onCast(callback) {
    const listener = (_, item) => callback(item)
    ipcRenderer.on("cast", listener)
    ipcRenderer.send("cast-ready")
    return () => ipcRenderer.removeListener("cast", listener)
  },
  game: (id) => ipcRenderer.invoke("game", id),
  play: (target) => ipcRenderer.invoke("play", target),
  control: (command, value) => ipcRenderer.send("control", command, value),
  listen(callback) {
    const listener = (_, state) => callback(state)
    ipcRenderer.on("status", listener)
    return () => ipcRenderer.removeListener("status", listener)
  },
}
contextBridge.exposeInMainWorld("desktop", desktop)
