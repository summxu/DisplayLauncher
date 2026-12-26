import { BrowserWindow, type BaseWindow } from "electron"
import { setTimeout as delay } from "node:timers/promises"
import { youkuPartition } from "./parse.ts"
import type { Account, LoginState } from "../shared/model.ts"

function readProfile(open: boolean) {
  const avatar = document.querySelector<HTMLElement>(".crmusercenter_avatar")
  if (!avatar) return
  if (/登录/.test(avatar.innerText)) {
    if (open) avatar.click()
    return null
  }
  const img = avatar.querySelector("img")
  if (img?.src.startsWith("https:") && img.complete && img.naturalWidth)
    return { name: avatar.title || img.alt || "优酷", avatar: img.src }
}

// Keep the official login form running. Only the image shown by Youku is sent to the local screen.
function readLogin() {
  const text = document.body?.innerText || ""
  if (/已过期|已失效|点击刷新/.test(text)) return "expired"
  if (/已扫码|扫码成功|手机上确认/.test(text)) return "scanned"
  if (/安全验证|滑块|请完成验证|请先阅读并同意/.test(text)) return "verification"
  const qr = document.querySelector<HTMLImageElement>(".qrcode-img .img-qrcode")
  if (qr?.naturalWidth && qr.offsetWidth && /^https:\/\/img\.alicdn\.com\//.test(qr.src)) return qr.src
}

async function openHome(parent: BaseWindow, signal: AbortSignal) {
  const view = new BrowserWindow({
    parent, show: false, width: 1200, height: 800, autoHideMenuBar: true,
    webPreferences: { partition: youkuPartition, backgroundThrottling: false, devTools: false },
  })
  const close = () => { if (!view.isDestroyed()) view.destroy() }
  signal.addEventListener("abort", close, { once: true })
  const web = view.webContents
  web.setWindowOpenHandler(() => ({ action: "deny" }))
  web.setAudioMuted(true)
  web.on("before-input-event", (_, key) => {
    if (key.type === "keyDown" && key.key === "Escape") close()
  })
  try {
    await web.loadURL("https://www.youku.com/")
    return view
  } catch (error) {
    close()
    throw error
  }
}

export async function youkuAccount(parent: BaseWindow): Promise<Account | null> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 18000)
  try {
    const view = await openHome(parent, controller.signal)
    await delay(1500)
    for (let i = 0; i < 6; i++) {
      const result = await view.webContents.executeJavaScript('(' + readProfile + ')(false)')
      if (result !== undefined) return result
      await delay(500)
    }
    throw Error("优酷登录状态暂不可用")
  } finally {
    clearTimeout(timeout)
    controller.abort()
  }
}

export async function youkuLogin(
  parent: BaseWindow, signal: AbortSignal, update: (state: LoginState) => void,
  onOfficial: (show: () => void) => void,
) {
  const timeout = AbortSignal.timeout(180000)
  const lifetime = AbortSignal.any([signal, timeout])
  let view: BrowserWindow | undefined
  try {
    view = await openHome(parent, lifetime)
    const web = view.webContents
    const show = () => {
      if (view && !view.isDestroyed()) {
        view.show()
        view.focus()
      }
    }
    onOfficial(show)
    let opened = false
    let last = ""
    let missingSince = 0
    while (!lifetime.aborted && !view.isDestroyed()) {
      await delay(650, undefined, { signal: lifetime })
      if (view.isDestroyed()) break
      if (web.isLoadingMainFrame()) continue
      const account = await web.executeJavaScript('(' + readProfile + ')(' + !opened + ')')
      if (account) return update({ status: "success" })
      if (account === null) opened = true
      const frame = web.mainFrame.framesInSubtree.find((f) => f.url.startsWith("https://cnpassport.youku.com/"))
      const result = await frame?.executeJavaScript('(' + readLogin + ')()').catch(() => undefined)
      if (result === "expired") return update({ status: "expired" })
      if (result) missingSince = 0
      else if (!missingSince) missingSince = Date.now()
      if (result === "verification" || /请验证|安全验证/.test(web.getTitle()) ||
          (!result && Date.now() - missingSince > (last ? 4000 : 12000))) {
        if (!view.isVisible()) {
          update({ status: "verification" })
          show()
        }
      } else if (result && result !== last) {
        last = result
        if (result === "scanned") update({ status: "scanned" })
        else update({ status: "waiting", image: result })
      }
    }
    if (!signal.aborted) update({ status: timeout.aborted ? "expired" : "cancelled" })
  } catch {
    if (!signal.aborted) update({ status: timeout.aborted ? "expired" : view?.isDestroyed() ? "cancelled" : "error" })
  } finally {
    if (view && !view.isDestroyed()) view.destroy()
  }
}
