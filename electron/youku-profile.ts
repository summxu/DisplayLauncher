import type { Account } from "../shared/model.ts"

// Serialized into the Youku homepage. Undefined means the header is still rendering.
export function readYoukuProfile(page: Pick<Document, "querySelector">, open = false): Account | null | undefined {
  const signedIn = page.querySelector<HTMLElement>(".crmusercenter_avatar_logined")
  const button = page.querySelector<HTMLElement>(".crmusercenter_avatar")
  const avatar = signedIn || button
  if (!avatar) return
  if (!signedIn && /登录/.test(avatar.innerText)) {
    if (open) avatar.click()
    return null
  }
  const img = avatar.querySelector("img")
  const src = img?.currentSrc || img?.src
  if (!src || !/^https?:\/\//i.test(src)) return
  // The launcher loads the image itself. Waiting for the hidden page's image can stall login.
  return { name: img?.title || img?.alt || avatar.title || "优酷", avatar: src.replace(/^http:/i, "https:") }
}

export function youkuLoginStep(result: string | undefined, title: string, missingMs: number) {
  if (result === "expired") return "expired"
  if (result === "verification" || /请验证|安全验证/.test(title)) return "verification"
  // A disappearing QR frame is normal after confirmation. Never show the homepage on a timer.
  if (!result && missingMs >= 20000) return "error"
  return "poll"
}
