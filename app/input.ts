import { useEffect } from "react"

export const focusItem = (el?: HTMLElement | null) => {
  el?.focus({ preventScroll: true })
  el?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" })
}
const buttons = () => {
  const scope = document.querySelector(".screen dialog[open]") || document.querySelector(".screen")
  return [...(scope?.querySelectorAll<HTMLElement>("button:not(:disabled),input") || [])].filter(
    (el) => el.offsetWidth,
  )
}
export function focusFirst(key?: string) {
  const all = buttons()
  focusItem(
    all.find((el) => key && el.dataset.key === key) ||
      all.find((el) => el.hasAttribute("data-first")) ||
      all.find((el) => el.getAttribute("aria-current") === "true") ||
      all[0],
  )
}

function move(key: string) {
  const active = document.activeElement as HTMLElement
  if (!active?.closest(".screen")) return focusFirst()
  const vertical = key === "ArrowUp" || key === "ArrowDown"
  const sign = key === "ArrowUp" || key === "ArrowLeft" ? -1 : 1
  const from = active.getBoundingClientRect()
  let score = Infinity
  let target
  for (const el of buttons()) {
    if (el === active) continue
    const rect = el.getBoundingClientRect()
    const x = (rect.left + rect.right - from.left - from.right) / 2
    const y = (rect.top + rect.bottom - from.top - from.bottom) / 2
    const distance = (vertical ? y : x) * sign
    if (distance < 3 || (!vertical && Math.abs(y) > Math.max(rect.height, from.height) * 0.45)) continue
    const cost = distance + Math.abs(vertical ? x : y) * 0.8
    if (cost < score) {
      score = cost
      target = el
    }
  }
  focusItem(target)
}
export function useInput(handle: (key: string) => boolean, enabled = true) {
  useEffect(() => {
    if (!enabled) return
    function onKey(e: KeyboardEvent) {
      if (e.ctrlKey || e.altKey || e.metaKey) return
      if (e.repeat && !e.key.startsWith("Arrow")) {
        e.preventDefault()
        return
      }
      if (handle(e.key)) e.preventDefault()
      else if (e.key.startsWith("Arrow")) {
        e.preventDefault()
        move(e.key)
      } else if (e.key === "Enter") {
        e.preventDefault()
        if (!e.repeat) (document.activeElement as HTMLElement)?.click()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [handle, enabled])
  useEffect(() => {
    if (!enabled) return
    let last = "",
      nextTime = 0
    let initial = true
    const poll = setInterval(() => {
      if (!document.hasFocus()) return
      const pad = [...navigator.getGamepads()].find(Boolean)
      if (!pad) {
        last = ""
        initial = false
        return
      }
      const keys: Record<number, string> = {
        0: "Enter",
        1: "Escape",
        4: "q",
        5: "e",
        12: "ArrowUp",
        13: "ArrowDown",
        14: "ArrowLeft",
        15: "ArrowRight",
      }
      const pressed = Object.keys(keys).find((i) => pad.buttons[Number(i)]?.pressed)
      const [x, y] = pad.axes
      const key = pressed
        ? keys[Number(pressed)]
        : Math.abs(x) > 0.55
          ? x > 0
            ? "ArrowRight"
            : "ArrowLeft"
          : Math.abs(y) > 0.55
            ? y > 0
              ? "ArrowDown"
              : "ArrowUp"
            : ""
      const now = performance.now()
      if (initial) {
        initial = false
        last = key
        nextTime = now + 410
        return
      }
      if (key && (key !== last || (now >= nextTime && key.startsWith("Arrow")))) {
        window.dispatchEvent(new KeyboardEvent("keydown", { key, cancelable: true }))
        nextTime = now + (key === last ? 130 : 410)
      }
      last = key
    }, 32)
    return () => clearInterval(poll)
  }, [enabled])
}
