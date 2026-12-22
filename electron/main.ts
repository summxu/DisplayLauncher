import { app, BaseWindow, dialog, globalShortcut, ipcMain, session, shell, WebContentsView } from "electron"
import { join, dirname } from "node:path"
import { spawn } from "node:child_process"
import { openLibrary } from "../server/database"
import { serve } from "../server/http"
import { parse, partition } from "./parse"
import { login } from "./login"
import {
  biliUrl,
  episodeKey,
  type Account,
  type CastPlaylist,
  type Control,
  type MediaState,
  type Playback,
  type Settings,
} from "../shared/model"

const port = 3210
const origin = "http://127.0.0.1:" + port
const folder = import.meta.dirname
let restore = () => {}
async function account(): Promise<Account | null> {
  const response = await session
    .fromPartition(partition)
    .fetch("https://api.bilibili.com/x/web-interface/nav", {
      credentials: "include",
      cache: "no-store",
      signal: AbortSignal.timeout(7000),
      headers: { Referer: "https://www.bilibili.com/" },
    })
  if (!response.ok) throw Error("登录状态暂不可用")
  const { data } = (await response.json()) as { data?: { isLogin: boolean; uname: string; face: string } }
  if (!data?.isLogin) return null
  return { name: data.uname, avatar: data.face?.replace(/^http:/, "https:") || "" }
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on("second-instance", () => restore())
  app
    .whenReady()
    .then(start)
    .catch((error) => {
      dialog.showErrorBox("启动失败", String(error))
      app.quit()
    })
}

async function start() {
  const root = app.getPath("userData")
  const library = openLibrary(join(root, "launcher.db"))
  const updateSettings = (value: Settings) => {
    if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: value.startup })
    library.saveSettings(value)
  }
  updateSettings(library.readSettings())
  let pendingCast: CastPlaylist | undefined
  let listening = false
  const server = await serve(
    port,
    root,
    join(folder, "client"),
    library,
    parse,
    updateSettings,
    async (item) => {
      if (screen.isDestroyed()) throw Error("大屏未就绪")
      pendingCast = item
      restore()
      if (screen.getURL() && new URL(screen.getURL()).pathname !== "/") {
        await screen.loadURL(origin)
      } else deliverCast()
    },
  )
  const win = new BaseWindow({ frame: false, fullscreen: true, show: false, backgroundColor: "#081630" })
  const ui = new WebContentsView({ webPreferences: { preload: join(folder, "preload.cjs") } })
  ui.setBackgroundColor("#00000000")
  win.contentView.addChildView(ui)
  const screen = ui.webContents
  function deliverCast() {
    if (!pendingCast || !listening) return
    screen.send("cast", pendingCast)
    pendingCast = undefined
  }
  ipcMain.on("cast-ready", (event) => {
    if (event.sender !== screen) return
    listening = true
    deliverCast()
  })
  ipcMain.handle("account", (event) => (event.sender === screen ? account() : null))
  screen.setWindowOpenHandler(() => ({ action: "deny" }))
  screen.on("will-navigate", (event, url) => {
    if (new URL(url).origin !== origin) event.preventDefault()
  })
  let active: { view: WebContentsView; target: Playback; last?: MediaState; saved: number } | undefined
  const resize = () => {
    const [width, height] = win.getContentSize()
    const bounds = { x: 0, y: 0, width, height }
    ui.setBounds(bounds)
    active?.view.setBounds(bounds)
  }
  restore = () => {
    if (win.isDestroyed()) return
    if (win.isMinimized()) win.restore()
    ui.setVisible(true)
    win.show()
    win.focus()
    screen.focus()
  }
  win.on("resize", resize)
  resize()
  globalShortcut.register("Control+Alt+Home", restore)
  const broadcast = (state: MediaState) => screen.send("status", state)
  function flush() {
    if (!active?.last || !active.last.ready) return
    const { position, duration, ended } = active.last
    active.saved = Date.now()
    const cast = active.target.cast
    if (cast) {
      library.saveCast({
        ...cast,
        name: cast.name === "临时投放" ? active.last.title || cast.name : cast.name,
        position,
        duration,
        updated: active.saved,
      })
    } else library.progress({ ...active.target, position, duration, finished: ended, updated: active.saved })
  }
  function stop() {
    if (!active) return
    flush()
    const { view } = active
    active = undefined
    win.contentView.removeChildView(view)
    if (!view.webContents.isDestroyed()) view.webContents.close()
    ui.setVisible(true)
    screen.focus()
    server.notify()
  }
  function overlay() {
    ui.setVisible(true)
    screen.focus()
  }
  function updateMedia(state: MediaState) {
    if (!active || active.last?.ended) return
    const paused = state.paused && !active.last?.paused
    const first = state.ready && !active.last?.ready
    active.last = state
    if (first || state.ended || paused || Date.now() - active.saved >= 5000) flush()
    if (first) {
      active.view.webContents.setAudioMuted(false)
      if (ui.getVisible()) screen.focus()
      server.notify()
    }
    if (state.ended) overlay()
    broadcast(state)
  }
  ipcMain.handle("play", (event, target: Playback) => {
    if (event.sender !== screen) return
    stop()
    const { tv, settings, history, casts } = library.snapshot()
    const episode =
      target.cast ||
      tv.find((t) => t.enabled && t.id === target.id)?.episodes.find((ep) => ep.key === target.key)
    if (!episode) throw Error("选集已失效")
    let resume = 0
    if (target.cast) {
      const previous = casts.find((item) => item.url === episode.url)
      if (previous && previous.position < previous.duration && !new URL(episode.url).searchParams.has("t"))
        resume = previous.position
    } else {
      const previous = history.find((h) => h.id === target.id && h.key === target.key)
      if (previous && !previous.finished) resume = previous.position
    }
    const view = new WebContentsView({
      webPreferences: { partition, preload: join(folder, "media.cjs"), backgroundThrottling: false },
    })
    const web = view.webContents
    active = { view, target, saved: 0 }
    web.setAudioMuted(true)
    view.setBackgroundColor("#000000")
    win.contentView.addChildView(view, 0)
    resize()
    overlay()
    web.setWindowOpenHandler(() => ({ action: "deny" }))
    // The official player can take keyboard focus when entering web fullscreen.
    web.on("focus", () => {
      setImmediate(() => {
        if (active?.view === view && ui.getVisible()) screen.focus()
      })
    })
    web.on("before-input-event", (e, input) => {
      if ((input.key === "Escape" || input.key === "Backspace") && input.type === "keyDown") {
        e.preventDefault()
        if (!input.isAutoRepeat && active?.view === view) {
          const wasVisible = ui.getVisible()
          overlay()
          if (wasVisible) screen.sendInputEvent({ type: "keyDown", keyCode: input.key })
        }
      }
    })
    web.on("dom-ready", () => {
      if (active?.view === view) web.send("configure", settings, resume)
    })
    web.on("did-navigate-in-page", (_, url, isMainFrame) => {
      if (!isMainFrame || active?.view !== view || !active.last?.ready) return
      const last = active.last
      if (last.duration - last.position > 1 || !url.startsWith("https://www.bilibili.com/")) return
      if (episodeKey(url) !== target.key) updateMedia({ ...last, position: last.duration, ended: true })
    })
    const problem = (message: string) => {
      if (active?.view === view && !active.last?.ready)
        broadcast({
          message,
          position: 0,
          duration: 0,
          paused: true,
          ended: false,
          quality: "",
          ready: false,
        })
    }
    web.loadURL(biliUrl(episode.url)).catch(() => problem("网页加载失败，请检查网络或返回重试"))
  })
  ipcMain.on("media-state", (event, state: MediaState) => {
    if (event.sender === active?.view.webContents) updateMedia(state)
  })
  ipcMain.on("control", (event, command: Control, value?: number) => {
    if (event.sender !== screen || !active) return
    if (command === "back") return stop()
    const web = active.view.webContents
    if (command === "official") {
      web.setAudioMuted(false)
      ui.setVisible(false)
      web.focus()
    } else web.send("command", command, value)
  })
  let loginRequest: AbortController | undefined
  function cancelLogin() {
    loginRequest?.abort()
    loginRequest = undefined
  }
  ipcMain.on("login", (event) => {
    if (event.sender !== screen || event.senderFrame !== screen.mainFrame) return
    cancelLogin()
    loginRequest = new AbortController()
    void login(session.fromPartition(partition), loginRequest.signal, (state) => {
      if (!screen.isDestroyed()) screen.send("login-state", state)
    })
  })
  ipcMain.on("cancel-login", (event) => {
    if (event.sender === screen) cancelLogin()
  })
  screen.on("render-process-gone", cancelLogin)
  screen.on("destroyed", cancelLogin)
  ipcMain.handle("game", async (event, id: string) => {
    if (event.sender !== screen) return
    const game = library.snapshot().games.find((g) => g.id === id && g.enabled)
    if (!game) throw Error("游戏已停用或删除")
    if (game.mode === "uri") await shell.openExternal(game.url)
    else {
      await new Promise<void>((resolve, reject) => {
        const child = spawn(game.url, game.args, {
          cwd: game.cwd || dirname(game.url),
          stdio: "ignore",
          detached: true,
        })
        child.once("error", reject)
        child.once("spawn", () => {
          child.once("exit", restore)
          child.unref()
          resolve()
        })
      })
    }
    library.played(id)
    server.notify()
  })
  ipcMain.on("quit", (event) => {
    if (event.sender === screen) app.quit()
  })
  win.on("close", stop)
  win.on("closed", () => {
    globalShortcut.unregisterAll()
    server.close()
    if (!screen.isDestroyed()) screen.close()
    library.close()
    app.quit()
  })
  screen.on("did-start-navigation", (_, url, inPlace) => {
    if (!inPlace && url.startsWith(origin)) {
      cancelLogin()
      listening = false
      stop()
    }
  })
  await screen.loadURL(origin)
  restore()
}
