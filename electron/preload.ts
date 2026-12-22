import { contextBridge, ipcRenderer } from "electron"
import type { Desktop, MediaState } from "../shared/model"

const desktop: Desktop = {
  quit: () => ipcRenderer.send("quit"),
  login: () => ipcRenderer.send("login"),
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
