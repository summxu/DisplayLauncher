import timers from "node:timers/promises"
import type { LoginState } from "../shared/model.ts"

const endpoint = "https://passport.bilibili.com/x/passport-login/web/qrcode/"

// Use the player's persistent session for both requests. Only the scan URL and UI states reach the renderer.
export async function login(
  session: Pick<Electron.Session, "fetch">,
  signal: AbortSignal,
  update: (state: LoginState) => void,
) {
  async function request<T>(path: string) {
    const response = await session.fetch(endpoint + path, {
      credentials: "include",
      cache: "no-store",
      signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
      headers: { Referer: "https://www.bilibili.com/" },
    })
    if (!response.ok) throw Error("登录请求失败")
    const { code, data } = (await response.json()) as { code: number; data: T }
    signal.throwIfAborted()
    if (code !== 0 || !data) throw Error("登录服务不可用")
    return data
  }

  try {
    const { url, qrcode_key } = await request<{ url: string; qrcode_key: string }>("generate")
    if (!qrcode_key || !url?.startsWith("https://account.bilibili.com/")) throw Error("无效的扫码地址")
    update({ status: "waiting", url })
    while (!signal.aborted) {
      await timers.setTimeout(2000, undefined, { signal })
      const { code } = await request<{ code: number }>("poll?qrcode_key=" + encodeURIComponent(qrcode_key))
      if (code === 0) return update({ status: "success" })
      if (code === 86038) return update({ status: "expired" })
      if (code === 86090) update({ status: "scanned" })
      else if (code !== 86101) return update({ status: "error" })
    }
  } catch {
    if (!signal.aborted) update({ status: "error" })
  }
}
