import { BrowserWindow, type BaseWindow } from "electron"
import { once } from "node:events"
import { setTimeout as delay } from "node:timers/promises"
import { youkuPartition } from "./parse.ts"
import { readYoukuProfile, youkuLoginStep } from "./youku-profile.ts"
import type { Account, LoginState } from "../shared/model.ts"

function profile(web: Electron.WebContents, open = false): Promise<Account | null | undefined> {
  return web.executeJavaScript('(' + readYoukuProfile + ')(document, ' + open + ')')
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
    // Read the header without waiting for unrelated homepage media to finish loading.
    await Promise.race([once(web, "dom-ready", { signal }), web.loadURL("https://www.youku.com/")])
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
    // The initial HTML can still show the signed-out button until the account request finishes.
    for (let i = 0; i < 10; i++) {
      await delay(500)
      const result = await profile(view.webContents)
      if (result || (result === null && i === 9)) return result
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
      const canOpen = !opened && !web.isLoadingMainFrame()
      const account = await profile(web, canOpen)
      if (account) return update({ status: "success", account })
      if (web.isLoadingMainFrame()) continue
      if (canOpen && account === null) opened = true
      const frame = web.mainFrame.framesInSubtree.find((f) => f.url.startsWith("https://cnpassport.youku.com/"))
      const result = await frame?.executeJavaScript('(' + readLogin + ')()').catch(() => undefined)
      if (result || view.isVisible()) missingSince = 0
      else if (!missingSince) missingSince = Date.now()
      const step = youkuLoginStep(result, web.getTitle(), missingSince ? Date.now() - missingSince : 0)
      if (step === "error" || step === "expired") return update({ status: step })
      if (step === "verification") {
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
