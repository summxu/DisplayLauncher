const { ipcRenderer } = require("electron")
let video
let resume
let applied = false
let started = false
let ended = false
let official = false
let style
let previousTime
let lastMessage = ""
let qualityStarted = false
let expected
let preview = false
let advertising = false
let waitingSince = 0
let trialEnded = false
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const player = () => document.getElementById("ykPlayer")
const visible = (el) => el?.getClientRects().length && getComputedStyle(el).visibility !== "hidden"
const active = (node) => node.matches('.active,.selected,.current,.on,[aria-checked="true"],[aria-selected="true"]')
const label = (node) => (node?.innerText || node?.textContent || "").replace(/去升级|免费试用/g, "").trim()
const menuSelector = '[class*="quality"],[class*="definition"],[class*="settings-hd"],[class*="clarity"]'
const normal = () => !advertising && !preview && !ended

function message(text) {
  if (text === lastMessage) return
  lastMessage = text
  ipcRenderer.send("media-state", {
    position: 0, duration: 0, paused: true, ready: false, ended: false, quality: "", message: text,
  })
}

function status() {
  if (!video || !started || !Number.isFinite(video.duration) || !video.duration || advertising) return
  lastMessage = ""
  ipcRenderer.send("media-state", {
    position: ended ? video.duration : video.currentTime, duration: video.duration,
    quality: video.videoHeight ? video.videoHeight + "P" : "",
    ready: true, paused: video.paused, ended, preview,
  })
}

async function chooseQuality() {
  const rejected = new Set()
  for (let i = 0; i < 12 && !official && normal(); i++) {
    const root = player()
    root?.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }))
    const menu = root?.querySelector(menuSelector)
    menu?.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }))
    await delay(500)
    if (!menu || !menu.isConnected || official || !normal()) continue
    const options = [...menu.querySelectorAll('li,button,[role="option"],[class*="item"]')]
      .filter((el) => label(el) && label(el).length < 35 && !el.querySelector('li,button,[role="option"]'))
    const choices = options.map((el) => {
      const text = label(el)
      const selected = active(el)
      const restricted = el.matches('[disabled],.disabled,[aria-disabled=true],.locked') ||
        [...el.querySelectorAll('[class*="lock"]')].some(visible) ||
        /登录|开通|购买|付费|试看|客户端|智能|音效|音质/.test(text) ||
        (!selected && /VIP|会员/i.test(text) && [...el.querySelectorAll("span,button,a")]
          .some((node) => visible(node) && /^(去升级|免费试用)$/.test(node.innerText.trim())))
      return { label: text, selected, restricted }
    })
    const index = await ipcRenderer.invoke("best-quality", choices, rejected)
    if (!normal() || official) return
    if (index < 0 || choices[index].selected) {
      menu.dispatchEvent(new MouseEvent("mouseleave", { bubbles: true }))
      if (index >= 0) return
      continue
    }
    const chosen = options[index]
    chosen.click()
    menu.dispatchEvent(new MouseEvent("mouseleave", { bubbles: true }))
    await delay(3000)
    if (active(chosen)) return
    rejected.add(choices[index].label)
  }
}

function fitPlayer() {
  if (style) return
  style = document.createElement("style")
  style.textContent = [
    "body :has(#ykPlayer) { transform:none!important; z-index:auto!important; overflow:visible!important }",
    "#ykPlayer { position:fixed!important; inset:0!important; width:100vw!important; height:100vh!important;",
    "z-index:2147483647!important; background:black!important }",
    "#ykPlayer video { object-fit:contain!important; width:100%!important; height:100%!important }",
    "#ykPlayer [class*='danmu-layer'], #ykPlayer [class*='danmaku-layer'],",
    "#ykPlayer [class*='danmaku-container'], #ykPlayer [class*='danmu-container'] { display:none!important }",
  ].join("\n")
  document.head.append(style)
  style.disabled = official
}

function isAd(root, media) {
  return !!media?.closest('[class*="ad-player"],[class*="ad-video"],[id*="adplayer"],[class*="advert"]') ||
    /广告剩余|广告倒计时|跳过广告|广告\s*\d+\s*秒|\d+\s*秒\s*(会员可关闭此广告|广告)|广告加载失败，视频稍后/.test(root.innerText) ||
    [...root.querySelectorAll('[class*="ad-count"],[class*="ad-skip"],[class*="ad-timer"]')].some(visible)
}

function attach() {
  if (ended || trialEnded) return
  const root = player()
  if (!root) {
    if (/验证|访问异常/.test(document.title) || location.href.includes("_____tmd_____"))
      message("优酷要求验证，请打开官方页面完成验证")
    return
  }
  fitPlayer()
  const current = location.pathname.match(/\/v_show\/id_([\w=-]+)\.html/)?.[1]
  if (expected && current && expected !== current) {
    if (started && normal() && video.duration - video.currentTime < 1.5) {
      ended = true
      status()
    } else message("优酷已切换视频，请重新选择剧集")
    return
  }
  const text = root.innerText
  const media = root.querySelector(".video-layer video") ||
    [...root.querySelectorAll("video")].filter(visible)
      .sort((a, b) => Number(a.paused) - Number(b.paused) || b.clientWidth - a.clientWidth)[0]
  const wasAd = advertising
  advertising = isAd(root, media)
  if (advertising) {
    if (!wasAd) {
      lastMessage = ""
      ipcRenderer.send("media-state", { ad: true, ready: false, paused: false, ended: false, position: 0, duration: 0, quality: "" })
    }
    return
  }
  if (wasAd) waitingSince = performance.now()
  if (/试看结束|试看已结束|开通会员观看|请登录后观看|购买后观看|播放失败|播放出错|暂不支持播放|浏览器不支持|无法播放/.test(text))
    return message("优酷暂时无法播放，请在官方页面查看登录、会员权益或浏览器要求")
  if (media?.error) return message("优酷视频加载失败，请打开官方页面查看")
  if (!media || media.readyState < 1 || !Number.isFinite(media.duration) || media.duration <= 0) {
    if (waitingSince && performance.now() - waitingSince > 15000)
      message("正片加载时间较长，请打开官方页面查看")
    return
  }
  if (video !== media) {
    video = media
    previousTime = undefined
  }
  preview ||= /正在试看|试看中|试看剩余|免费试看\s*\d/.test(text)
  if (!qualityStarted && !preview && !official) {
    qualityStarted = true
    const toggle = root.querySelector('[title="关闭弹幕"],[aria-label="关闭弹幕"],[class*="danmu"] input:checked')
    toggle?.click()
    void chooseQuality().catch(() => {})
  }
  if (!applied && media.readyState >= 2) {
    applied = true
    if (!preview && resume < media.duration && Math.abs(media.currentTime - resume) > 0.5)
      media.currentTime = resume
    if (media.paused) media.play().catch(() => message("请在官方页面开始播放"))
  }
  if (!applied || media.seeking) return
  if (!started && !media.paused && media.currentTime > previousTime) started = true
  if (started) waitingSince = 0
  previousTime = media.currentTime
  status()
}

window.addEventListener("ended", (event) => {
  const root = player()
  if (!root || event.target !== video || !started || ended || advertising || isAd(root, video)) return
  if (preview || /试看结束|试看已结束/.test(root.innerText)) {
    trialEnded = true
    return message("试看已结束，请在优酷官方页面查看播放权益")
  }
  ended = true
  status()
}, true)

ipcRenderer.once("configure", (_, position, _live, key) => {
  resume = position ?? 0
  expected = key?.startsWith("youku:") ? key.slice(6) : undefined
  attach()
  setInterval(attach, 350)
})
ipcRenderer.on("command", (_, command, value) => {
  if (command === "official" || command === "back") {
    official = command === "official"
    if (style) style.disabled = official
    return
  }
  if (!video || advertising || ended || trialEnded) return
  if (command === "pause") video.pause()
  if (command === "toggle") {
    if (video.paused) video.play().catch(status)
    else video.pause()
  }
  if (command === "seek" && !preview) video.currentTime = Math.max(0, Math.min(value, video.duration))
  status()
})
