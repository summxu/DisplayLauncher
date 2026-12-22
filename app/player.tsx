import { useEffect, useRef, useState } from "react"
import type { TV, MediaState } from "../shared/model"
import { Icon } from "./icons"
import Dancer from "./dancer"
import { focusFirst, focusItem, useInput } from "./input"

function clock(seconds: number) {
  const minutes = Math.floor(seconds / 60)
  return minutes + ":" + String(Math.floor(seconds % 60)).padStart(2, "0")
}

type Props = {
  show: Pick<TV, "name" | "episodes" | "id">
  index: number
  cast?: boolean
  play: (index: number) => void
  close: () => void
  autoplay: boolean
}
export default function Player({ show, index, cast, play, close, autoplay }: Props) {
  const [state, setState] = useState<MediaState>({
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
  const hide = useRef<ReturnType<typeof setTimeout>>(undefined)
  const episode = show.episodes[index]
  const desktop = window.desktop
  const singleCast = cast && show.episodes.length === 1
  const name = singleCast ? state.title || show.name : show.name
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
      if (status.ready) {
        clearTimeout(slowTimer)
        setError("")
      }
      if (status.ended) {
        if (autoplay && index + 1 < show.episodes.length) play(index + 1)
        else close()
      } else setState(status)
    })
    desktop
      .play({
        id: show.id,
        key: episode.key,
        cast: cast ? { id: show.id, name: singleCast ? show.name : episode.name, url: episode.url } : undefined,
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
    else (document.activeElement as HTMLElement)?.blur()
    reveal()
  }, [menu, error, state.ready, slow])
  useInput((key) => {
    reveal()
    if (key === "Escape" || key === "Backspace") {
      if (menu) setMenu(false)
      else close()
    } else if (key === "ArrowDown" && !singleCast) setMenu(true)
    else if (menu) {
      if (key === "ArrowUp") setMenu(false)
      else if (key === "ArrowLeft" || key === "ArrowRight") {
        const button = document.activeElement
        focusItem(
          (key === "ArrowLeft"
            ? button?.previousElementSibling
            : button?.nextElementSibling) as HTMLElement | null,
        )
      } else return false
    } else if (error || (slow && !state.ready)) return false
    else if (!state.ready) return true
    else if (key === " " || key === "Enter") desktop?.control("toggle")
    else if (key === "ArrowLeft" || key === "ArrowRight")
      desktop?.control("seek", state.position + (key === "ArrowLeft" ? -10 : 10))
    else if (key !== "ArrowUp") return false
    return true
  })
  return (
    <main
      className={"screen player" + (state.ready ? "" : " loading")}
      onMouseMove={reveal}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return
        if (menu) setMenu(false)
        else if (state.ready) desktop?.control("toggle")
      }}
    >
      {!state.ready && (
        <div className="loading-message">
          {error ? (
            <>
              <p role="alert">{error}</p>
              <div className="actions">
                {desktop && (
                  <button data-first={!menu || undefined} onClick={() => desktop.control("official")}>
                    官方页面
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <Dancer />
              {slow && (
                <button
                  className="official"
                  aria-label="打开官方页面"
                  title="打开官方页面"
                  onClick={() => desktop?.control("official")}
                >
                  <Icon name="external" />
                </button>
              )}
            </>
          )}
        </div>
      )}
      {(menu || (state.ready && (visible || state.paused))) && (
        <>
          <div className="now-playing">
            <strong>
              {name}
              {!singleCast && name !== episode.name && " · " + episode.name}
            </strong>
            {state.quality && <span className="quality">{state.quality}</span>}
          </div>
          <div className="controls">
            {menu && (
              <div className="episodes">
                {show.episodes.map((ep, i) => (
                  <button
                    key={ep.key}
                    aria-current={index === i}
                    data-first={index === i || undefined}
                    onClick={() => (index === i ? setMenu(false) : play(i))}
                  >
                    <small>第 {i + 1} 集</small>
                    <span>{ep.name}</span>
                  </button>
                ))}
              </div>
            )}
            {state.ready && (
              <div className="timeline">
                <button
                  aria-label={state.paused ? "播放" : "暂停"}
                  onClick={() => desktop?.control("toggle")}
                >
                  <Icon name={state.paused ? "play" : "pause"} />
                </button>
                {clock(state.position)}
                <input
                  type="range"
                  aria-label="进度"
                  value={state.position}
                  max={state.duration}
                  step="0.1"
                  onChange={(e) => desktop?.control("seek", Number(e.target.value))}
                />
                {clock(state.duration)}
                {!singleCast && <button onClick={() => setMenu(!menu)}>{menu ? "收起" : "↓ 选集"}</button>}
              </div>
            )}
          </div>
        </>
      )}
    </main>
  )
}
