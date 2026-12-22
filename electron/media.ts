import { ipcRenderer } from "electron"
import type { Control, Settings } from "../shared/model"
import { bestQuality } from "./quality"

let video: HTMLVideoElement | undefined
let ended = false
let resume = 0
let settings: Settings
let live = false
let official = false
let liveStyle: HTMLStyleElement | undefined
let ready = false
let lastDuration = 0
let startedAt = 0
let lastChange = 0
let selectingQuality = false
let liveQuality = ""
let resumeApplied = false
let playbackStart: number | undefined
let promptClosed = false

const element = (selector: string) => document.querySelector<HTMLElement>(selector)
function status() {
  if (!video || !ready) return
  if (!live && Number.isFinite(video.duration) && video.duration > 0) lastDuration = video.duration
  if (!live && !lastDuration) return
  ended ||= video.ended
  const label = live
    ? element("#live-player .selected-qn")?.textContent?.trim() || liveQuality
    : element(".bpx-player-ctrl-quality-menu-item:is(.bpx-state-active,.active) .bpx-player-ctrl-quality-text")
        ?.textContent?.trim()
  ipcRenderer.send("media-state", {
    position: live ? 0 : ended ? lastDuration : video.currentTime,
    duration: lastDuration,
    quality: label && !label.includes("自动") ? label : video.videoHeight ? video.videoHeight + "P" : "",
    title: document.title
      .replace(/(?:[_\s-]+哔哩哔哩.*|-(?:番剧|电影|电视剧|纪录片|国创|综艺)-.*-bilibili|[-_]bilibili)$/i, "")
      .trim(),
    ready,
    paused: video.paused,
    ended,
  })
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function selectQuality() {
  const vip = !live && (await ipcRenderer.invoke("quality-vip").catch(() => false))
  const rejected = new Set<string>()
  let pending = ""
  let clickedAt = 0
  let confirmed = ""
  const deadline = performance.now() + 18000
  while (!official && !ended && performance.now() < deadline) {
    // Live controls and their menu are mounted only while hovered.
    if (live) {
      element("#live-player")?.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }))
      await delay(250)
    }
    const menu = element(live ? "#live-player .quality-wrap" : ".bpx-player-ctrl-quality")
    if (!menu) {
      await delay(500)
      continue
    }
    menu.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }))
    await delay(350)
    if (official || ended) return
    const items = menu.querySelectorAll<HTMLElement>(
      live ? ".panel .list-it" : ".bpx-player-ctrl-quality-menu-item",
    )
    const choices = Array.from(items, (item) => {
      const text = item.querySelector(".bpx-player-ctrl-quality-text") || item
      const selected = item.matches(".bpx-state-active,.active,.selected,[aria-checked=true]")
      const restricted =
        item.matches("[disabled],.disabled,[aria-disabled=true]") ||
        !!item.querySelector("[class*='badge-need'],.bpx-player-ctrl-quality-badge-pay") ||
        /登录|购买|付费|试看/.test(item.textContent || "") ||
        (!vip && !selected && /会员/.test(item.textContent || ""))
      return { item, label: text.textContent?.trim() || "", selected, restricted }
    })
    const selected = choices.find((choice) => choice.selected)?.label
    if (live && selected) liveQuality = selected
    // A click can open a login prompt or leave the player on Auto. Read the menu again before accepting it.
    if (pending) {
      const prompt = element(live ? "#switch-login-guide-vm .close-btn" : ".bili-mini-close-icon")
      if (prompt?.offsetWidth) {
        prompt.click()
        rejected.add(pending)
        pending = ""
      } else if (selected === pending) pending = ""
      else if (selected && performance.now() - clickedAt >= 3500) {
        rejected.add(pending)
        pending = ""
      }
    }
    const best = bestQuality(choices, rejected)
    const stable = best?.selected && best.label === confirmed
    confirmed = best?.selected ? best.label : ""
    if (best && !best.selected && !pending) {
      pending = best.label
      clickedAt = lastChange = performance.now()
      best.item.click()
    }
    menu.dispatchEvent(new MouseEvent("mouseleave", { bubbles: true }))
    if (stable && !pending) return
    await delay(650)
  }
}

function configure(media: HTMLVideoElement) {
  const now = performance.now()
  const full = element(".bpx-player-ctrl-web")
  const toggle = document.querySelector<HTMLInputElement>(".bpx-player-dm-switch input")
  const dismiss = element(".bili-mini-close-icon")
  if (!promptClosed && dismiss?.offsetWidth) {
    promptClosed = true
    dismiss.click()
    lastChange = now
    playbackStart = undefined
  }
  if (now - startedAt < 4000) {
    if (now - lastChange >= 500) {
      if (full && !full.classList.contains("bpx-state-entered")) {
        full.click()
        lastChange = now
      }
      if (settings.hideDanmaku && toggle?.checked) {
        toggle.click()
        lastChange = now
      }
    }
    if (
      !full?.classList.contains("bpx-state-entered") ||
      (settings.hideDanmaku && (!toggle || toggle.checked)) ||
      selectingQuality
    )
      return
  }
  const bounds = media.getBoundingClientRect()
  if (bounds.width < innerWidth * 0.97 || bounds.height < innerHeight * 0.97) return
  if (now - lastChange < 700 || media.readyState < 2) return
  if (!resumeApplied) {
    resumeApplied = true
    if (resume < media.duration && Math.abs(media.currentTime - resume) > 0.2) {
      media.currentTime = resume
    }
  }
  if (playbackStart === undefined) {
    playbackStart = media.seeking ? resume : media.currentTime
    if (media.paused) media.play().catch(status)
  }
  checkPlayback()
}

function checkPlayback() {
  if (!video || ready || playbackStart === undefined || video.paused || video.seeking) return
  if (video.currentTime > playbackStart) {
    ready = true
    status()
  }
}

function configureLive(media: HTMLVideoElement) {
  if (media.readyState < 2 || playbackStart !== undefined) return
  // Keep the official live player mounted so it can switch streams and reconnect.
  if (!liveStyle) {
    liveStyle = document.createElement("style")
    liveStyle.textContent = `
      /* The page header, gifts and chat sit above several nested player stacking contexts. */
      body :has(#live-player) { z-index: auto !important; }
      #live-player {
        position: fixed !important; inset: 0 !important; z-index: 2147483647 !important;
        width: 100vw !important; height: 100vh !important; background: black !important;
      }
      #live-player video { width: 100% !important; height: 100% !important; object-fit: contain !important; }
      ${settings.hideDanmaku ? "#live-player .web-player-danmaku { display: none !important; }" : ""}
    `
    document.head.append(liveStyle)
    liveStyle.disabled = official
  }
  playbackStart = media.currentTime
  if (media.paused) media.play().catch(status)
}

function attach() {
  if (ended || !settings) return
  const media = document.querySelector<HTMLVideoElement>(
    live ? "#live-player video" : ".bpx-player-video-wrap video, #bilibili-player video, video",
  )
  if (!media) return
  if (video !== media) {
    if (!ready) {
      playbackStart = undefined
      resumeApplied = false
    }
    video?.removeEventListener("pause", status)
    video?.removeEventListener("timeupdate", checkPlayback)
    video = media
    media.addEventListener("pause", status)
    media.addEventListener("timeupdate", checkPlayback)
  }
  if (media.readyState < 1 || (!live && !Number.isFinite(media.duration))) return
  if (!startedAt) {
    startedAt = performance.now()
    if (settings.bestQuality) {
      selectingQuality = true
      void selectQuality().finally(() => {
        selectingQuality = false
      })
    }
  }
  if (live) {
    if (selectingQuality && performance.now() - startedAt < 4000) return
    if (!ready) configureLive(media)
    else status()
    return
  }
  if (!ready) configure(media)
  else status()
}
// The official page may replace the video node before its own end handlers return.
window.addEventListener(
  "ended",
  (event) => {
    if (!ready || event.target !== video) return
    ended = true
    status()
  },
  true,
)
ipcRenderer.on("configure", (_, prefs: Settings, position: number, isLive = false) => {
  settings = prefs
  live = isLive
  resume = position || Math.max(0, Number(new URL(location.href).searchParams.get("t")) || 0)
  attach()
})
ipcRenderer.on("command", (_, command: Control, value: number) => {
  if (command === "official" || command === "back") {
    official = command === "official"
    if (official) liveQuality = ""
    if (liveStyle) liveStyle.disabled = official
    return
  }
  if (!video) return
  if (command === "toggle") {
    if (video.paused) video.play().catch(status)
    else video.pause()
  }
  if (!live && command === "seek") video.currentTime = Math.max(0, Math.min(value, video.duration))

  status()
})
setInterval(attach, 350)
