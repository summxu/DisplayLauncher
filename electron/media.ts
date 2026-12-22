import { ipcRenderer } from "electron"
import type { Control, Settings } from "../shared/model"

let video: HTMLVideoElement | undefined
let attempts = 0
let qualitySet = false
let ended = false
let resume = 0
let settings: Settings
let started = false
let lastDuration = 0

function status() {
  if (!video) return
  if (Number.isFinite(video.duration) && video.duration > 0) lastDuration = video.duration
  if (!lastDuration) return
  ended ||= video.ended
  ipcRenderer.send("media-state", {
    position: ended ? lastDuration : video.currentTime,
    duration: lastDuration,
    volume: video.volume,
    paused: video.paused,
    ended,
  })
}
const element = (selector: string) => document.querySelector<HTMLElement>(selector)
function configure() {
  const player = element(".bpx-player-container, .bpx-player-primary-area, #bilibili-player")
  if (!player || !video || !settings || attempts >= 20) return
  attempts++
  const full = element(".bpx-player-ctrl-web")
  if (full && !full.classList.contains("bpx-state-entered") && attempts % 4 === 2) full.click()
  if (settings.hideDanmaku) {
    const toggle = document.querySelector<HTMLInputElement>(".bpx-player-dm-switch input")
    if (toggle?.checked && attempts % 4 === 2) toggle.click()
  }
  if (settings.bestQuality && !qualitySet && attempts % 4 === 3) {
    const menu = element(".bpx-player-ctrl-quality")
    menu?.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }))
    setTimeout(() => {
      const choices = Array.from(document.querySelectorAll<HTMLElement>(".bpx-player-ctrl-quality-menu-item"))
      const best = choices.find(
        (item) =>
          !item.matches("[disabled],.disabled,[aria-disabled=true]") &&
          !item.querySelector("[class*='badge-need'],.bpx-player-ctrl-quality-badge-pay") &&
          !/登录|会员|购买|自动/.test(item.textContent || "") &&
          /\d+[pPkK]|超清|高清|原画/.test(item.textContent || ""),
      )
      qualitySet = !!best
      if (best && !best.matches(".bpx-state-active,.active")) best.click()
      menu?.dispatchEvent(new MouseEvent("mouseleave", { bubbles: true }))
    }, 600)
  }
}

function attach() {
  if (ended || !settings) return
  const media = document.querySelector<HTMLVideoElement>(
    ".bpx-player-video-wrap video, #bilibili-player video, video",
  )
  if (!media) return
  if (video !== media) {
    video = media
    media.addEventListener("pause", status)
  }
  if (media.readyState < 1 || !Number.isFinite(media.duration)) return
  configure()
  if (!started) {
    started = true
    if (resume > 0 && resume < media.duration) media.currentTime = resume
    media.play().catch(status)
  }
  status()
}
// The official page may replace the video node before its own end handlers return.
window.addEventListener(
  "ended",
  (event) => {
    if (event.target !== video) return
    ended = true
    status()
  },
  true,
)
ipcRenderer.on("configure", (_, prefs: Settings, position: number) => {
  settings = prefs
  resume = position
  attach()
})
ipcRenderer.on("command", (_, command: Control, value: number) => {
  if (!video) return
  if (command === "toggle") {
    if (video.paused) video.play().catch(status)
    else video.pause()
  }
  if (command === "seek") video.currentTime = Math.max(0, Math.min(value, video.duration))
  if (command === "volume") {
    video.muted = false
    video.volume = Math.max(0, Math.min(1, value))
  }
  status()
})
setInterval(attach, 500)
