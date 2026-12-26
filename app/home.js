import { createElement as h, Fragment, useEffect, useLayoutEffect, useRef, useState } from "react"
import { QRCodeSVG } from "qrcode.react"
import { playbackSummary, livePlaylist, liveStatuses, latestProgress } from "../shared/catalog.js"
import { Icon } from "./icons.js"
import { useInput, focusFirst, focusItem } from "./input.js"
import Player from "./player.js"

const tabs = [
  ["tv", "电视"],
  ["game", "游戏"],
  ["live", "直播"],
  ["photo", "照片墙"],
  ["camera", "监控"],
]
function Clock() {
  const [now, setNow] = useState()
  useEffect(() => {
    setNow(new Date())
    const interval = setInterval(() => setNow(new Date()), 10000)
    return () => clearInterval(interval)
  }, [])
  return h("time", null, now && "周" + "日一二三四五六"[now.getDay()], "　", now?.toTimeString().slice(0, 5))
}

const platforms = { bilibili: "哔哩哔哩", youku: "优酷" }
function LoginDialog({ platform, onSuccess, close }) {
  const dialog = useRef(null)
  const retry = useRef(null)
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState()
  useLayoutEffect(() => {
    const modal = dialog.current
    modal.showModal()
    return () => modal.close()
  }, [])
  useEffect(() => window.desktop?.login(platform, setState), [attempt, platform])
  useEffect(() => {
    if (state?.status === "success") {
      if (state.account) onSuccess(state.account)
      close()
    } else if (state?.status === "cancelled") close()
    else retry.current?.focus()
  }, [state, close, onSuccess])
  const failed = state?.status === "expired" || state?.status === "error"
  return h(
    "dialog",
    {
      className: "login-dialog",
      ref: dialog,
      "aria-labelledby": "login-title",
      onCancel: close,
      onClick: (event) => {
        if (event.target === event.currentTarget) close()
      },
    },
    h(
      "div",
      null,
      h("button", { className: "dismiss", "aria-label": "关闭", onClick: close }, "×"),
      h("h2", { id: "login-title" }, platforms[platform] + "扫码登录"),
      h(
        "div",
        { className: "qr" },
        state?.status === "waiting"
          ? state.image
            ? h("img", { src: state.image, alt: "优酷登录二维码", referrerPolicy: "no-referrer" })
            : h(QRCodeSVG, { value: state.url, marginSize: 4, level: "M", title: "登录二维码" })
          : failed
            ? h(
                "button",
                {
                  ref: retry,
                  onClick: () => {
                    setState(undefined)
                    setAttempt(attempt + 1)
                  },
                },
                "刷新二维码",
              )
            : state?.status === "scanned" || state?.status === "success"
              ? h("span", { className: "scanned" }, "✓")
              : h("span", { className: "qr-pending" }),
      ),
      h(
        "p",
        { role: "status" },
        state?.status === "expired"
          ? "二维码已过期"
          : failed
            ? "获取失败，请检查网络"
            : state?.status === "scanned"
              ? "已扫码，请在手机上确认"
              : state?.status === "verification"
                ? "请在优酷官方页面完成验证"
                : "使用" + platforms[platform] + "客户端扫一扫",
      ),
      platform === "youku" && state && !failed &&
        h("button", { className: "official-login", onClick: () => window.desktop.officialLogin() },
          "查看协议或在官方页面验证"),
    ),
  )
}

function Profile({ platform, login, open }) {
  const [account, setAccount] = useState()
  useEffect(() => {
    const desktop = window.desktop
    if (!desktop || login) return
    let current = 0
    function refresh() {
      const request = ++current
      desktop
        ?.account(platform)
        .then((value) => {
          if (request !== current) return
          if (value && document.activeElement?.dataset.key === platform) focusFirst()
          setAccount(value)
        })
        .catch(() => {
          // Keep the previous avatar on temporary network errors.
        })
    }
    // A completed Youku login already returned the account from the active page.
    if (!account) refresh()
    window.addEventListener("focus", refresh)
    const timer = setInterval(refresh, platform === "youku" ? 600000 : 60000)
    return () => {
      current++
      clearInterval(timer)
      window.removeEventListener("focus", refresh)
    }
  }, [login, platform])
  if (account)
    return h("img", {
      className: "avatar",
      src: account.avatar,
      referrerPolicy: "no-referrer",
      alt: platforms[platform] + " · " + account.name,
      title: platforms[platform] + " · " + account.name,
    })
  return h(
    "button",
    {
      className: "login",
      "data-key": platform,
      "aria-haspopup": "dialog",
      onClick: () => open({ platform, onSuccess: setAccount }),
      "aria-label": "登录" + platforms[platform],
    },
    h("span", null, platform === "youku" ? "优酷" : "bilibili"),
    "去登录",
  )
}

function Card({ item, action, progress }) {
  const title = useRef(null)
  const [brokenCover, setBrokenCover] = useState("")
  const show = "episodes" in item ? item : undefined
  const room = "title" in item ? item : undefined
  const cover = item.cover || show?.episodes[0]?.cover
  const watched = progress?.label
  useEffect(() => {
    const el = title.current
    const observer = new ResizeObserver(() => {
      const overflow = el.scrollWidth - el.clientWidth
      el.style.setProperty("--distance", -overflow + "px")
      el.style.setProperty("--duration", Math.max(4, overflow / (innerWidth * 0.035)) + "s")
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [item.name])
  return h(
    "button",
    {
      className: "card",
      "data-key": item.id,
      onClick: action,
      onMouseMove: (event) => {
        if (event.movementX || event.movementY) event.currentTarget.focus({ preventScroll: true })
      },
      "aria-label": [item.name, watched, room && liveStatuses[room.status]].filter(Boolean).join("，"),
    },
    h(
      "span",
      { className: "art" },
      cover && cover !== brokenCover
        ? h("img", {
            src: cover,
            referrerPolicy: "no-referrer",
            alt: "",
            draggable: false,
            onError: () => setBrokenCover(cover),
          })
        : room
          ? h(Icon, { name: "live" })
          : show
            ? h(Icon, { name: "tv" })
            : null,
      watched && h("span", { className: "progress-tag" }, watched),
      room && h("span", { className: "progress-tag live-status " + room.status }, liveStatuses[room.status]),
    ),
    h(
      "span",
      { className: "caption" },
      h("span", { ref: title, className: "title" }, h("span", null, item.name)),
    ),
  )
}

export default function Home({ catalog }) {
  const [tab, setTab] = useState(0)
  const [exiting, setExiting] = useState(false)
  const [login, setLogin] = useState(false)
  const [playing, play] = useState()
  const [message, notify] = useState("")
  const [launching, setLaunching] = useState(false)
  const memory = useRef(undefined)
  const shows = catalog.tv.filter((item) => item.status === "visible")
  const games = catalog.games.filter((item) => item.enabled)
  const history = latestProgress(catalog.history)
  useEffect(
    () =>
      window.desktop?.onCast((playlist) => {
        setExiting(false)
        setLogin(false)
        play(playlist)
      }),
    [],
  )
  useEffect(() => {
    if (playing) return
    if (exiting) focusFirst()
    else if (document.activeElement === document.body) focusFirst(memory.current)
  }, [playing, exiting, catalog])
  useEffect(() => {
    const timer = setTimeout(() => notify(""), 3500)
    return () => clearTimeout(timer)
  }, [message])
  useEffect(() => {
    let timer
    function mouse() {
      document.body.classList.remove("idle")
      clearTimeout(timer)
      timer = setTimeout(() => document.body.classList.add("idle"), 3000)
    }
    mouse()
    window.addEventListener("mousemove", mouse)
    return () => {
      clearTimeout(timer)
      document.body.classList.remove("idle")
      window.removeEventListener("mousemove", mouse)
    }
  }, [])
  useInput((key) => {
    if (key === "Escape" || key === "Backspace") {
      if (login) setLogin(false)
      else setExiting(!exiting)
      return true
    }
    if (login || exiting) return false
    const nav = document.querySelectorAll(".home nav button")
    if (key === "q" || key === "e") {
      focusItem(nav[(tab + (key === "q" ? -1 : 1) + tabs.length) % tabs.length])
      return true
    }
    const active = document.activeElement
    if (active.closest("header") && (key === "ArrowLeft" || key === "ArrowRight")) {
      const buttons = [...document.querySelectorAll(".home header button")]
      const index = buttons.indexOf(active)
      focusItem(buttons[index + (key === "ArrowLeft" ? -1 : 1)])
      return true
    }
    if (key !== "ArrowUp" && key !== "ArrowDown") return false
    const grid = document.querySelector(".grid")
    if (active.closest("header")) {
      if (key === "ArrowDown") focusItem(document.querySelector(".panel button"))
      return true
    }
    if (active.closest(".panel")) {
      if (grid) {
        const cards = [...grid.querySelectorAll("button")]
        const cols = getComputedStyle(grid).gridTemplateColumns.split(" ").length
        const index = cards.indexOf(active)
        if (key === "ArrowDown") {
          if ((Math.floor(index / cols) + 1) * cols < cards.length)
            focusItem(cards[Math.min(index + cols, cards.length - 1)])
          return true
        }
        if (index >= cols) {
          focusItem(cards[index - cols])
          return true
        }
      }
      if (key === "ArrowUp") focusItem(nav[tab])
      return true
    }
    return false
  }, !playing)
  async function launch(game) {
    if (launching) return
    if (!window.desktop) return notify("请在大屏上启动游戏")
    setLaunching(true)
    notify("正在启动 " + game.name)
    try {
      await window.desktop.game(game.id)
    } catch (error) {
      notify("启动失败，请检查启动地址和参数 · " + String(error))
    } finally {
      setLaunching(false)
    }
  }
  if (playing)
    return h(Player, {
      key: playing.id + ":" + playing.index + ":" + playing.start,
      show: playing,
      play: (index) => play({ ...playing, index, start: undefined }),
      close: () => play(undefined),
    })
  const [icon, label] = tabs[tab]
  if (exiting)
    return h(
      "main",
      { className: "screen home " + icon },
      h(
        "div",
        { className: "empty" },
        h("h2", null, "确定退出启动器？"),
        h(
          "div",
          { className: "actions" },
          h("button", { "data-first": true, onClick: () => setExiting(false) }, "取消"),
          h("button", { onClick: () => window.desktop?.quit() }, "退出"),
        ),
      ),
    )
  return h(
    "main",
    {
      className: "screen home " + icon,
      onFocus: (e) => {
        memory.current = e.target.dataset.key
      },
    },
    h(
      "header",
      null,
      h(
        "nav",
        null,
        tabs.map(([name, title], i) =>
          h(
            "button",
            {
              key: name,
              "data-key": name,
              "aria-current": tab === i,
              onFocus: () => setTab(i),
              onMouseMove: (e) => {
                if (e.movementX || e.movementY) e.currentTarget.focus()
              },
              onClick: () => setTab(i),
            },
            h(Icon, { name }),
            title,
          ),
        ),
      ),
      h(
        "aside",
        null,
        h(Clock, null),
        Object.keys(platforms).map((platform) => h(Profile, {
          key: platform, platform, login: login?.platform === platform,
          open: (request) => (window.desktop ? setLogin(request) : notify("请在大屏上登录")),
        })),
      ),
    ),
    h(
      "div",
      { className: "panel", key: icon },
      icon === "tv" && shows.length > 0
        ? h(
            "div",
            { className: "grid" },
            shows.map((show) => {
              const progress = playbackSummary(show, history.get(show.id))
              return h(Card, {
                key: show.id,
                item: show,
                progress,
                action: () => play({ ...show, index: progress.index }),
              })
            }),
          )
        : icon === "game" && games.length > 0
          ? h(
              "div",
              { className: "grid" },
              games.map((game) => h(Card, { key: game.id, item: game, action: () => launch(game) })),
            )
          : icon === "live" && catalog.live.length > 0
            ? h(
                "div",
                { className: "grid" },
                catalog.live.map((room) =>
                  h(Card, {
                    key: room.id,
                    item: room,
                    action: () => {
                      if (room.status === "offline") return notify("主播暂未开播")
                      play(livePlaylist(room))
                    },
                  }),
                ),
              )
            : h(
                "div",
                { className: "empty" },
                h(Icon, { name: icon }),
                icon === "live"
                  ? h(Fragment, null, h("h2", null, "还没有直播资源"))
                  : icon === "tv" || icon === "game"
                    ? h(Fragment, null, h("h2", null, "还没有", label, "资源"))
                    : h("h2", null, "敬请期待"),
              ),
    ),
    message && h("p", { className: "toast" }, message),
    login && h(LoginDialog, { ...login, close: () => setLogin(false) }),
  )
}
