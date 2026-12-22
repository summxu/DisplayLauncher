import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { QRCodeSVG } from "qrcode.react"
import { useOutletContext } from "react-router"
import {
  playbackSummary,
  type Account,
  type Catalog,
  type Cast,
  type TV,
  type Game,
  type LoginState,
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

function LoginDialog({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const retry = useRef<HTMLButtonElement>(null)
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<LoginState>()
  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])
  useEffect(() => window.desktop?.login(setState), [attempt])
  useEffect(() => {
    if (state?.status === "success") close()
    else retry.current?.focus()
  }, [state, close])
  const failed = state?.status === "expired" || state?.status === "error"
  return (
    <dialog
      className="login-dialog"
      ref={dialog}
      aria-labelledby="login-title"
      onCancel={close}
      onClick={(event) => {
        if (event.target === event.currentTarget) close()
      }}
    >
      <div>
        <button className="dismiss" aria-label="关闭" onClick={close}>
          ×
        </button>
        <h2 id="login-title">哔哩哔哩扫码登录</h2>
        <div className="qr">
          {state?.status === "waiting" ? (
            <QRCodeSVG value={state.url} marginSize={4} level="M" title="登录二维码" />
          ) : failed ? (
            <button
              ref={retry}
              onClick={() => {
                setState(undefined)
                setAttempt(attempt + 1)
              }}
            >
              刷新二维码
            </button>
          ) : state ? (
            <span className="scanned">✓</span>
          ) : (
            <span className="qr-pending" />
          )}
        </div>
        <p role="status">
          {state?.status === "expired"
            ? "二维码已过期"
            : failed
              ? "获取失败，请检查网络"
              : state?.status === "scanned"
                ? "已扫码，请在手机上确认"
                : "使用哔哩哔哩客户端扫一扫"}
        </p>
      </div>
    </dialog>
  )
}

function Profile({ login, open }: { login: boolean; open: () => void }) {
  const [account, setAccount] = useState<Account | null>()
  useEffect(() => {
    const desktop = window.desktop
    if (!desktop || login) return
    let current = 0
    function refresh() {
      const request = ++current
      desktop
        ?.account()
        .then((value) => {
          if (request !== current) return
          if (value && document.activeElement?.matches(".login")) focusFirst()
          setAccount(value)
        })
        .catch(() => {
          if (request === current) setAccount(undefined)
        })
    }
    refresh()
    window.addEventListener("focus", refresh)
    const timer = setInterval(refresh, 60000)
    return () => {
      current++
      clearInterval(timer)
      window.removeEventListener("focus", refresh)
    }
  }, [login])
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
      aria-haspopup="dialog"
      onClick={open}
      aria-label="登录哔哩哔哩"
    >
      <span>bilibili</span>去登录
    </button>
  )
}

function Card({
  item,
  action,
  progress,
}: {
  item: TV | Game
  action: () => void
  progress?: ReturnType<typeof playbackSummary>
}) {
  const title = useRef<HTMLSpanElement>(null)
  const [brokenCover, setBrokenCover] = useState("")
  const show = "episodes" in item ? item : undefined
  const cover = item.cover || show?.episodes[0]?.cover
  const count = show?.episodes.length || 0
  const duration = show?.episodes[0]?.duration || 0
  const { percent, index = 0 } = progress || {}
  const watched =
    percent === 100
      ? "已看完"
      : percent !== undefined
        ? (count > 1 ? "续播第 " + (index + 1) + " 集 · " : "已看 ") + percent + "%"
        : ""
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
    <button
      className="card"
      data-key={item.id}
      onClick={action}
      onMouseMove={(event) => {
        if (event.movementX || event.movementY) event.currentTarget.focus({ preventScroll: true })
      }}
      aria-label={[item.name, watched].filter(Boolean).join("，")}
    >
      <span className="art">
        {cover && cover !== brokenCover ? (
          <img
            src={cover}
            referrerPolicy="no-referrer"
            alt=""
            draggable={false}
            onError={() => setBrokenCover(cover)}
          />
        ) : (
          <Icon name={show ? "tv" : "game"} />
        )}
        {percent !== undefined && (
          <span className="watch-track">
            <span style={{ width: (percent === "<1" ? 0.5 : percent) + "%" }} />
          </span>
        )}
      </span>
      <span className="caption">
        <span ref={title} className="title">
          <span>{item.name}</span>
        </span>
        {show ? (
          <span className="details">
            <Icon name={count > 1 ? "collection" : "play"} />
            {count > 1
              ? "共 " + count + " 集"
              : duration
                ? Math.ceil(duration / 60) + " 分钟"
                : show.kind || "单集"}
            {watched && <span className="percent">{watched}</span>}
          </span>
        ) : (
          <span className="game-mark">
            <Icon name="game" />
          </span>
        )}
      </span>
    </button>
  )
}

export default function Home() {
  const catalog = useOutletContext<Catalog>()
  const [tab, setTab] = useState(0)
  const [exiting, setExiting] = useState(false)
  const [login, setLogin] = useState(false)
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
        setLogin(false)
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
      if (login) setLogin(false)
      else setExiting(!exiting)
      return true
    }
    if (login) return false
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
          <Profile login={login} open={() => (window.desktop ? setLogin(true) : notify("请在大屏上登录"))} />
        </aside>
      </header>
      <div className="panel" key={icon}>
        {tab === 0 && shows.length > 0 ? (
          <div className="grid">
            {shows.map((show) => {
              const progress = playbackSummary(show, history.get(show.id) || [])
              return (
                <Card
                  key={show.id}
                  item={show}
                  progress={progress}
                  action={() => play({ show, index: progress.index })}
                />
              )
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
      {login && <LoginDialog close={() => setLogin(false)} />}
    </main>
  )
}
