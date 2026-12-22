import { contextBridge, ipcRenderer } from "electron"
import type { CastPlaylist, Desktop, LoginState, MediaState } from "../shared/model"

const desktop: Desktop = {
  quit: () => ipcRenderer.send("quit"),
  login(callback) {
    const listener = (_: Electron.IpcRendererEvent, state: LoginState) => callback(state)
    ipcRenderer.on("login-state", listener)
    ipcRenderer.send("login")
    return () => {
      ipcRenderer.removeListener("login-state", listener)
      ipcRenderer.send("cancel-login")
    }
  },
  account: () => ipcRenderer.invoke("account"),
  onCast(callback) {
    const listener = (_: Electron.IpcRendererEvent, item: CastPlaylist) => callback(item)
    ipcRenderer.on("cast", listener)
    ipcRenderer.send("cast-ready")
    return () => ipcRenderer.removeListener("cast", listener)
  },
  game: (id) => ipcRenderer.invoke("game", id),
  play: (target) => ipcRenderer.invoke("play", target),
  control: (command, value) => ipcRenderer.send("control", command, value),
  listen(callback) {
    const listener = (_: Electron.IpcRendererEvent, state: MediaState) => callback(state)
    ipcRenderer.on("status", listener)
    return () => ipcRenderer.removeListener("status", listener)
  },
}
contextBridge.exposeInMainWorld("desktop", desktop)
