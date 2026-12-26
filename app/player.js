import { createElement as h, Fragment, useEffect, useRef, useState } from "react"
import { Icon } from "./icons.js"
import Dancer from "./dancer.js"
import { focusFirst, focusItem, useInput } from "./input.js"

function clock(seconds) {
  const minutes = Math.floor(seconds / 60)
  return minutes + ":" + String(Math.floor(seconds % 60)).padStart(2, "0")
}

export default function Player({ show, play, close }) {
  const { index, start, live } = show
  const [state, setState] = useState({
    position: 0,
    duration: 0,
    paused: true,
    ready: false,
    quality: "",
    ended: false,
  })
  const [visible, setVisible] = useState(true)
  const [menu, setMenu] = useState(false)
  const [error, setError] = useState("")
  const [slow, setSlow] = useState(false)
  const hide = useRef(undefined)
  const episode = show.episodes[index]
  const youku = !live && new URL(episode.url).hostname.endsWith(".youku.com")
  const desktop = window.desktop
  const single = show.episodes.length === 1
  function reveal() {
    setVisible(true)
    clearTimeout(hide.current)
    hide.current = setTimeout(() => setVisible(false), 3000)
  }
  useEffect(() => {
    if (!desktop) {
      setError("请在启动器内播放")
      return
    }
    let opened = false
    const slowTimer = setTimeout(() => setSlow(true), 30000)
    const detach = desktop.listen((status) => {
      if (!opened) return
      if (status.message) setError(status.message)
      if (status.ready || status.ad) {
        clearTimeout(slowTimer)
        setError("")
      }
      if (status.ended) {
        if (index + 1 < show.episodes.length) play(index + 1)
        else close()
      } else setState(status)
    })
    desktop
      .play({
        id: show.id,
        key: episode.key,
        start,
        live,
      })
      .then(() => {
        opened = true
      })
      .catch((err) => setError(String(err)))
    return () => {
      clearTimeout(slowTimer)
      clearTimeout(hide.current)
      detach()
      desktop.control("back")
    }
  }, [])
  useEffect(() => {
    if (menu && document.activeElement?.closest(".episodes")) return
    if (menu || error || (slow && !state.ready)) focusFirst()
    else document.activeElement?.blur()
    reveal()
  }, [menu, error, state.ready, slow])
  useInput((key) => {
    reveal()
    if (key === "Escape" || key === "Backspace") {
      if (menu) setMenu(false)
      else close()
    } else if (key === "ArrowDown" && live) desktop?.control("official")
    else if (key === "ArrowDown" && !single) setMenu(true)
    else if (menu) {
      if (key === "ArrowUp") setMenu(false)
      else if (key === "ArrowLeft" || key === "ArrowRight") {
        const button = document.activeElement
        focusItem(key === "ArrowLeft" ? button?.previousElementSibling : button?.nextElementSibling)
      } else return false
    } else if (error || (slow && !state.ready && !state.ad)) return false
    else if (!state.ready) return true
    else if (key === " " || key === "Enter") desktop?.control("toggle")
    else if (!live && (key === "ArrowLeft" || key === "ArrowRight"))
      desktop?.control("seek", state.position + (key === "ArrowLeft" ? -10 : 10))
    else if (key !== "ArrowUp") return false
    return true
  })
  return h(
    "main",
    {
      className: "screen player" + (state.ready || state.ad ? "" : " loading"),
      onMouseMove: reveal,
      onClick: (e) => {
        if (e.target !== e.currentTarget) return
        if (menu) setMenu(false)
        else if (state.ready) desktop?.control("toggle")
      },
    },
    !state.ready && !state.ad &&
      h(
        "div",
        { className: "loading-message" },
        error || slow
          ? h(
              Fragment,
              null,
              h("p", { role: "alert" }, error || "加载时间较长，可在官方页面检查播放状态"),
              h(
                "div",
                { className: "actions" },
                desktop &&
                  h(
                    "button",
                    { "data-first": !menu || undefined, onClick: () => desktop.control("official") },
                    "官方页面",
                  ),
                desktop && youku &&
                  h("button", { onClick: () => desktop.control("external") }, "用系统浏览器打开"),
              ),
            )
          : h(Fragment, null, h(Dancer, null)),
      ),
    (menu || (state.ready && (visible || state.paused))) &&
      h(
        Fragment,
        null,
        h(
          "div",
          { className: "now-playing" },
          h(
            "strong",
            null,
            show.name,
            (!single || live) && episode.name && show.name !== episode.name && " · " + episode.name,
          ),
          state.quality && h("span", { className: "quality" }, state.quality),
        ),
        h(
          "div",
          { className: "controls" },
          menu &&
            h(
              "div",
              { className: "episodes" },
              show.episodes.map((ep, i) =>
                h(
                  "button",
                  {
                    key: ep.key,
                    "aria-current": index === i,
                    "data-first": index === i || undefined,
                    onClick: () => (index === i ? setMenu(false) : play(i)),
                  },
                  h("small", null, "第 ", i + 1, " 集"),
                  h("span", null, ep.name),
                ),
              ),
            ),
          state.ready &&
            h(
              "div",
              { className: "timeline" },
              h(
                "button",
                { "aria-label": state.paused ? "播放" : "暂停", onClick: () => desktop?.control("toggle") },
                h(Icon, { name: state.paused ? "play" : "pause" }),
              ),
              h(
                Fragment,
                null,
                clock(state.position),
                h("input", {
                  type: "range",
                  "aria-label": "进度",
                  value: state.position,
                  max: state.duration,
                  step: "0.1",
                  onChange: (e) => desktop?.control("seek", Number(e.target.value)),
                }),
                clock(state.duration),
              ),
            ),
        ),
      ),
  )
}
