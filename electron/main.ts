import { app, BaseWindow, globalShortcut, ipcMain, session, shell, WebContentsView } from "electron"
import { join, dirname } from "node:path"
import { spawn } from "node:child_process"
import { openLibrary } from "../server/database.ts"
import { serve } from "../server/http.ts"
import { parse, partition, youkuPartition } from "./parse.ts"
import { youkuLogin, youkuAccount } from "./youku-login.ts"
import { login } from "./login.ts"
import { bestQuality, type Quality } from "./quality.ts"
import {
  biliUrl,
  tvLink,
  type LoginState,
  type Platform,
  episodeKey,
  type Account,
  type CastPlaylist,
  type Control,
  type MediaState,
  type Playback,
} from "../shared/model.ts"

const port = 3210
const origin = "http://127.0.0.1:" + port
const folder = import.meta.dirname
async function account(): Promise<(Account & { vip: boolean }) | null> {
  const response = await session
    .fromPartition(partition)
    .fetch("https://api.bilibili.com/x/web-interface/nav", {
      credentials: "include",
      cache: "no-store",
      signal: AbortSignal.timeout(7000),
      headers: { Referer: "https://www.bilibili.com/" },
    })
  if (!response.ok) throw Error("登录状态暂不可用")
  const { data } = (await response.json()) as {
    data?: { isLogin: boolean; uname: string; face: string; vipStatus?: number; vip?: { status: number } }
  }
  if (!data?.isLogin) return null
  return {
    name: data.uname,
    avatar: data.face?.replace(/^http:/, "https:") || "",
    vip: (data.vip?.status ?? data.vipStatus) === 1,
  }
}

export async function start() {
  const root = app.getPath("userData")
  const library = openLibrary(join(root, "launcher.db"))
  let pendingCast: CastPlaylist | undefined
  let listening = false
  const server = await serve(port, root, library, parse, async (item) => {
    if (screen.isDestroyed()) throw Error("大屏未就绪")
    pendingCast = item
    restore()
    if (screen.getURL() && new URL(screen.getURL()).pathname !== "/") {
      await screen.loadURL(origin)
    } else deliverCast()
  })
  const win = new BaseWindow({
    frame: false,
    fullscreen: true,
    show: false,
    backgroundColor: "#081630",
    icon: join(folder, "../launcher.ico"),
  })
  const ui = new WebContentsView({
    webPreferences: { preload: join(folder, "preload.cjs"), devTools: false },
  })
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
  ipcMain.handle("account", (event, platform: Platform) => {
    if (event.sender !== screen || event.senderFrame !== screen.mainFrame) return null
    return platform === "youku" ? youkuAccount(win) : account()
  })
  screen.setWindowOpenHandler(() => ({ action: "deny" }))
  screen.on("will-navigate", (event, url) => {
    if (new URL(url).origin !== origin) event.preventDefault()
  })
  let active: { view: WebContentsView; target: Playback; last?: MediaState; saved: number; external?: string } | undefined
  const resize = () => {
    const [width, height] = win.getContentSize()
    const bounds = { x: 0, y: 0, width, height }
    ui.setBounds(bounds)
    active?.view.setBounds(bounds)
  }
  function restore() {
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
    if (!active?.last || !active.last.ready || active.last.preview || active.target.live) return
    const { position, duration, ended } = active.last
    active.saved = Date.now()
    library.progress({ ...active.target, position, duration, finished: ended, updated: active.saved })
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
    if (active && !ui.getVisible()) active.view.webContents.send("command", "back")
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
      if (active.target.live) library.playedLive(active.target.id)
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
    const { tv, live, history } = library.snapshot()
    const episode = target.live
      ? live.find((room) => room.id === target.id)
      : tv
          .find((t) => t.status !== "disabled" && t.id === target.id)
          ?.episodes.find((ep) => ep.key === target.key)
    if (!episode) throw Error(target.live ? "直播间已删除" : "选集已失效")
    const link = target.live ? { url: biliUrl(episode.url), platform: "bilibili" } : tvLink(episode.url)
    const youku = link.platform === "youku"
    const previous = history.find((h) => h.id === target.id && h.key === target.key)
    const resume = target.live
      ? 0
      : (target.start ?? (previous && !previous.finished ? previous.position : 0))
    const view = new WebContentsView({
      webPreferences: {
        partition: youku ? youkuPartition : partition,
        preload: join(folder, youku ? "youku-media.cjs" : "media.cjs"),
        backgroundThrottling: false,
        devTools: false,
      },
    })
    const web = view.webContents
    web.ipc.handle("best-quality", (_, choices: Quality[], rejected: Set<string>) => {
      const best = bestQuality(choices, rejected)
      return best ? choices.indexOf(best) : -1
    })
    if (!target.live && !youku) {
      const vip = account()
        .then((user) => !!user?.vip)
        .catch(() => false)
      web.ipc.handle("quality-vip", () => vip)
    }
    active = { view, target, saved: 0, external: youku ? link.url : undefined }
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
      if (active?.view !== view) return
      if (youku && !ui.getVisible()) web.send("command", "official")
      web.send("configure", resume, target.live, target.key)
    })
    web.on("did-navigate-in-page", (_, url, isMainFrame) => {
      if (youku || target.live || !isMainFrame || active?.view !== view || !active.last?.ready) return
      const last = active.last
      if (last.duration - last.position > 1 || !url.startsWith("https://www.bilibili.com/")) return
      if (/^https:\/\/www\.bilibili\.com\/(video\/(BV\w+|av\d+)|bangumi\/play\/(ss|ep)\d+)/i.test(url) &&
          episodeKey(url) !== target.key)
        updateMedia({ ...last, position: last.duration, ended: true })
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
    web.loadURL(link.url).catch(() => problem("网页加载失败，请检查网络或返回重试"))
  })
  ipcMain.on("media-state", (event, state: MediaState) => {
    if (!active || event.sender !== active.view.webContents) return
    if (state.ad) {
      active.view.webContents.setAudioMuted(false)
      return broadcast(state)
    }
    if (state.message && !state.ready) return broadcast(state)
    updateMedia(state)
  })
  ipcMain.on("control", (event, command: Control, value?: number) => {
    if (event.sender !== screen || !active) return
    if (command === "back") return stop()
    const web = active.view.webContents
    if (command === "external" && active.external) {
      web.setAudioMuted(true)
      web.send("command", "pause")
      void shell.openExternal(active.external).catch(() => {
        if (!web.isDestroyed()) web.setAudioMuted(false)
      })
      return
    }
    if (command === "official") {
      web.send("command", "official")
      web.setAudioMuted(false)
      ui.setVisible(false)
      web.focus()
    } else web.send("command", command, value)
  })
  let loginRequest: AbortController | undefined
  let officialLogin: (() => void) | undefined
  function cancelLogin() {
    officialLogin = undefined
    loginRequest?.abort()
    loginRequest = undefined
  }
  ipcMain.on("official-login", (event) => {
    if (event.sender === screen && event.senderFrame === screen.mainFrame) officialLogin?.()
  })
  ipcMain.on("login", (event, platform: Platform) => {
    if (event.sender !== screen || event.senderFrame !== screen.mainFrame) return
    cancelLogin()
    loginRequest = new AbortController()
    const { signal } = loginRequest
    const update = (state: LoginState) => {
      if (!signal.aborted && !screen.isDestroyed()) screen.send("login-state", platform, state)
    }
    if (platform === "youku") {
      void youkuLogin(win, signal, update, (show) => { if (!signal.aborted) officialLogin = show })
    } else void login(session.fromPartition(partition), signal, update)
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
  win.on("close", cancelLogin)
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
  return restore
}
