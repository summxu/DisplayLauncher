import { useEffect, useRef, useState } from "react"
import { useOutletContext } from "react-router"
import {
  playbackSummary,
  type Account,
  type Catalog,
  type Cast,
  type TV,
  type Game,
  type Item,
  type Progress,
} from "../shared/model"
import { Icon } from "./icons"
import { useInput, focusFirst, focusItem } from "./input"
import Player from "./player"
import "./screen.css"

const tabs = [
  ["tv", "电视"],
  ["game", "游戏"],
  ["photo", "照片墙"],
  ["camera", "监控"],
] as const

type Playing = { show: Pick<TV, "id" | "name" | "episodes">; index: number; cast?: Cast }

function Clock() {
  const [now, setNow] = useState<Date>()
  useEffect(() => {
    setNow(new Date())
    const interval = setInterval(() => setNow(new Date()), 10000)
    return () => clearInterval(interval)
  }, [])
  return (
    <time>
      {now && "周" + "日一二三四五六"[now.getDay()]}　{now?.toTimeString().slice(0, 5)}
    </time>
  )
}

function Profile() {
  const [account, setAccount] = useState<Account | null>()
  useEffect(() => {
    const desktop = window.desktop
    if (!desktop) return
    let current = 0
    function refresh() {
      const request = ++current
      desktop
        ?.account()
        .then((value) => {
          if (request === current) setAccount(value)
        })
        .catch(() => {
          if (request === current) setAccount(undefined)
        })
    }
    refresh()
    window.addEventListener("focus", refresh)
    const timer = setInterval(refresh, 60000)
    return () => {
      clearInterval(timer)
      window.removeEventListener("focus", refresh)
    }
  }, [])
  if (account)
    return (
      <img
        className="avatar"
        src={account.avatar}
        referrerPolicy="no-referrer"
        alt={account.name}
        title={account.name}
      />
    )
  return (
    <button
      className="login"
      data-key="login"
      onClick={() => window.desktop?.login()}
      aria-label="登录哔哩哔哩"
    >
      <span>bilibili</span>去登录
    </button>
  )
}

function Card({ item, action, percent }: { item: Item; action: () => void; percent?: number | string }) {
  const title = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const el = title.current!
    const observer = new ResizeObserver(() => {
      const overflow = el.scrollWidth - el.clientWidth
      el.style.setProperty("--distance", -overflow + "px")
      el.style.setProperty("--duration", Math.max(4, overflow / (innerWidth * 0.035)) + "s")
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [item.name])
  return (
    <button className="card" data-key={item.id} onClick={action} aria-label={item.name}>
      <span className="art">
        {item.cover ? (
          <img src={item.cover} referrerPolicy="no-referrer" alt="" draggable={false} />
        ) : (
          <Icon name={"episodes" in item ? "tv" : "game"} />
        )}
      </span>
      <span className="caption">
        <span ref={title} className="title">
          <span>{item.name}</span>
        </span>
        {percent !== undefined && <span className="percent">{percent}%</span>}
      </span>
    </button>
  )
}

export default function Home() {
  const catalog = useOutletContext<Catalog>()
  const [tab, setTab] = useState(0)
  const [exiting, setExiting] = useState(false)
  const [playing, play] = useState<Playing>()
  const [message, notify] = useState("")
  const [launching, setLaunching] = useState(false)
  const memory = useRef<string>(undefined)
  const shows = catalog.tv.filter((item) => item.enabled)
  const games = catalog.games.filter((item) => item.enabled)
  const history = new Map<string, Progress[]>()
  for (const entry of catalog.history) {
    const records = history.get(entry.id)
    if (records) records.push(entry)
    else history.set(entry.id, [entry])
  }
  useEffect(
    () =>
      window.desktop?.onCast((cast) => {
        setExiting(false)
        play({
          cast,
          index: 0,
          show: {
            id: cast.id,
            name: cast.name,
            episodes: [{ key: cast.id, name: cast.name, url: cast.url, duration: 0, cover: "" }],
          },
        })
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
    let timer: ReturnType<typeof setTimeout>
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
      setExiting(!exiting)
      return true
    }
    if (key === "F2") {
      window.location.href = "/admin"
      return true
    }
    if (exiting) return false
    const nav = document.querySelectorAll<HTMLButtonElement>(".home nav button")
    if (key === "q" || key === "e") {
      focusItem(nav[(tab + (key === "q" ? -1 : 1) + tabs.length) % tabs.length])
      return true
    }
    const active = document.activeElement as HTMLElement
    if (active.closest("header") && (key === "ArrowLeft" || key === "ArrowRight")) {
      const buttons = [...document.querySelectorAll<HTMLButtonElement>(".home header button")]
      const index = buttons.indexOf(active as HTMLButtonElement)
      focusItem(buttons[index + (key === "ArrowLeft" ? -1 : 1)])
      return true
    }
    if (key !== "ArrowUp" && key !== "ArrowDown") return false
    const grid = document.querySelector<HTMLElement>(".grid")
    if (active.closest("header")) {
      if (key === "ArrowDown") focusItem(document.querySelector<HTMLElement>(".panel button"))
      return true
    }
    if (active.closest(".panel")) {
      if (grid) {
        const cards = [...grid.querySelectorAll("button")]
        const cols = getComputedStyle(grid).gridTemplateColumns.split(" ").length
        const index = cards.indexOf(active as HTMLButtonElement)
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
  async function launch(game: Game) {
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
    return (
      <Player
        key={playing.show.id + ":" + playing.index}
        {...playing}
        play={(index) => play({ ...playing, index })}
        autoplay={!playing.cast && catalog.settings.autoplay}
        close={() => play(undefined)}
      />
    )
  const [icon, label] = tabs[tab]
  if (exiting)
    return (
      <main className={"screen home " + icon}>
        <div className="empty">
          <h2>确定退出启动器？</h2>
          <div className="actions">
            <button data-first onClick={() => setExiting(false)}>
              取消
            </button>
            <button onClick={() => window.desktop?.quit()}>退出</button>
          </div>
        </div>
      </main>
    )
  return (
    <main
      className={"screen home " + icon}
      onFocus={(e) => {
        memory.current = e.target.dataset.key
      }}
    >
      <header>
        <nav>
          {tabs.map(([name, title], i) => (
            <button
              key={name}
              data-key={name}
              aria-current={tab === i}
              onFocus={() => setTab(i)}
              onMouseMove={(e) => {
                if (e.movementX || e.movementY) e.currentTarget.focus()
              }}
              onClick={() => setTab(i)}
            >
              <Icon name={name} />
              {title}
            </button>
          ))}
        </nav>
        <aside>
          <Clock />
          <Profile />
        </aside>
      </header>
      <div className="panel" key={icon}>
        {tab === 0 && shows.length > 0 ? (
          <div className="grid">
            {shows.map((show) => {
              const { index, percent } = playbackSummary(show, history.get(show.id) || [])
              return <Card key={show.id} item={show} percent={percent} action={() => play({ show, index })} />
            })}
          </div>
        ) : tab === 1 && games.length > 0 ? (
          <div className="grid">
            {games.map((game) => (
              <Card key={game.id} item={game} action={() => launch(game)} />
            ))}
          </div>
        ) : (
          <div className="empty">
            <Icon name={icon} />
            {tab < 2 ? (
              <>
                <h2>还没有{label}资源</h2>
                <button
                  data-key="manage"
                  onClick={() => (window.location.href = "/admin/" + (tab === 0 ? "tv" : "games"))}
                >
                  资源管理
                </button>
                {catalog.addresses.map((url) => (
                  <small key={url}>{url}</small>
                ))}
              </>
            ) : (
              <h2>敬请期待</h2>
            )}
          </div>
        )}
      </div>
      {message && <p className="toast">{message}</p>}
    </main>
  )
}
