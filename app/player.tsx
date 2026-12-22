import { useEffect, useRef, useState } from "react"
import type { TV, MediaState } from "../shared/model"
import { Icon } from "./icons"
import { focusFirst, useInput } from "./input"

function clock(seconds: number) {
  const minutes = Math.floor(seconds / 60)
  return minutes + ":" + String(Math.floor(seconds % 60)).padStart(2, "0")
}
type Props = {
  show: TV
  index: number
  restart: boolean
  play: (index: number) => void
  close: () => void
  autoplay: boolean
}
export default function Player({ show, index, restart, play, close, autoplay }: Props) {
  const [state, setState] = useState<MediaState>({
    paused: true,
    position: 0,
    duration: 0,
    volume: 1,
    ended: false,
  })
  const [visible, setVisible] = useState(true)
  const [menu, setMenu] = useState<"controls" | "episodes" | null>(null)
  const [error, setError] = useState("")
  const hide = useRef<ReturnType<typeof setTimeout>>(undefined)
  const ep = show.episodes[index]
  const desktop = window.desktop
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
    const detach = desktop.listen((status) => {
      if (status.ended) {
        if (autoplay && index + 1 < show.episodes.length) play(index + 1)
        else close()
      } else setState(status)
    })
    desktop.play({ id: show.id, key: ep.key, restart }).catch((err) => setError(String(err)))
    reveal()
    return () => {
      clearTimeout(hide.current)
      detach()
      desktop.control("back")
    }
  }, [])
  useEffect(() => {
    if (menu) focusFirst()
    else (document.activeElement as HTMLElement)?.blur()
    reveal()
  }, [menu])
  useInput((key) => {
    reveal()
    if (key === "Escape" || key === "Backspace") {
      if (menu) setMenu(null)
      else close()
    } else if (key === " " || (!menu && key === "Enter")) desktop?.control("toggle")
    else if (menu) return false
    else if (key === "ArrowUp" || key === "ArrowDown") setMenu("controls")
    else if (key === "ArrowLeft" || key === "ArrowRight")
      desktop?.control("seek", state.position + (key === "ArrowLeft" ? -10 : 10))
    else return false
    return true
  })
  const message = error || state.message || (!state.duration && "正在打开哔哩哔哩…")
  return (
    <main
      className="screen player"
      onMouseMove={reveal}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          if (menu) setMenu(null)
          else desktop?.control("toggle")
        }
      }}
    >
      {message && <p className="toast">{message}</p>}
      {(visible || menu || state.paused || message) && (
        <div className="controls">
          <h2>
            <button aria-label="返回" onClick={close}>
              <Icon name="back" />
            </button>
            {show.name}　{ep.name !== show.name && ep.name}
          </h2>
          {menu === "episodes" && (
            <div className="episodes">
              {show.episodes.map((episode, i) => (
                <button
                  key={episode.key}
                  data-first={index === i || undefined}
                  onClick={() => (index === i ? setMenu(null) : play(i))}
                >
                  {episode.name}
                </button>
              ))}
            </div>
          )}
          <div className="timeline">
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
          </div>
          <div className="actions">
            <button disabled={!index} onClick={() => play(index - 1)}>
              上一集
            </button>
            <button onClick={() => desktop?.control("seek", state.position - 10)}>−10 秒</button>
            <button data-first={menu === "controls" || undefined} onClick={() => desktop?.control("toggle")}>
              {state.paused ? "播放" : "暂停"}
            </button>
            <button onClick={() => desktop?.control("seek", state.position + 10)}>+10 秒</button>
            <button disabled={index + 1 >= show.episodes.length} onClick={() => play(index + 1)}>
              下一集
            </button>
            <button onClick={() => setMenu(menu === "episodes" ? "controls" : "episodes")}>选集</button>
            <button onClick={() => desktop?.control("volume", state.volume - 0.1)}>音量 −</button>
            {Math.round(state.volume * 100)}%
            <button onClick={() => desktop?.control("volume", state.volume + 0.1)}>＋</button>
            <button title="按 Esc 返回" onClick={() => desktop?.control("official")}>
              官方页面
            </button>
          </div>
        </div>
      )}
    </main>
  )
}
