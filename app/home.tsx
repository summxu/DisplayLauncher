import { useEffect, useRef, useState, type ReactNode } from "react"
import { useOutletContext } from "react-router"
import type { Catalog, TV, Game, Item, Progress } from "../shared/model"
import { Icon, type SymbolName } from "./icons"
import { useInput, focusFirst } from "./input"
import Player from "./player"
import "./screen.css"

const tabs = [
  ["tv", "电视"],
  ["game", "游戏"],
  ["photo", "照片墙"],
  ["camera", "监控"],
] as const
type Page = "main" | "history" | "details" | "settings" | "exit"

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
function Heading({ icon, children, more }: { icon: SymbolName; children: ReactNode; more?: () => void }) {
  return (
    <h2>
      <Icon name={icon} />
      {children}
      {more && (
        <button data-key="more" onClick={more}>
          更多 <Icon name="next" />
        </button>
      )}
    </h2>
  )
}
export function Art({ cover, name }: { cover: string; name: string }) {
  return cover ? <img src={cover} alt="" draggable={false} /> : <span className="fallback">{name}</span>
}
function Bar({ progress }: { progress?: Progress }) {
  if (!progress?.duration) return null
  const percent = Math.min(100, Math.round((100 * progress.position) / progress.duration))
  return (
    <span className="progress">
      <i>
        <b style={{ width: percent + "%" }} />
      </i>
      {percent}%
    </span>
  )
}
function Card({
  item,
  action,
  group,
  progress,
  first,
  description,
  cover,
}: {
  item: Item
  action: () => void
  group: string
  progress?: Progress
  first?: boolean
  description?: string
  cover?: string
}) {
  return (
    <button
      className={"card " + group}
      data-key={group + item.id}
      data-first={first || undefined}
      onClick={action}
      aria-label={item.name}
    >
      <Art cover={cover || item.cover} name={group === "recent" ? item.name : ""} />
      <span className="caption">
        <Icon name="play" />
        {group === "recent" ? (
          <Bar progress={progress} />
        ) : (
          <span>
            {item.name}
            {description && <small>{description}</small>}
          </span>
        )}
      </span>
    </button>
  )
}
export default function Home() {
  const catalog = useOutletContext<Catalog>()
  const [tab, setTab] = useState(0)
  const [page, setPage] = useState<Page>("main")
  const [selected, select] = useState<TV>()
  const [playing, play] = useState<number>()
  const restart = useRef(false)
  const [message, notify] = useState("")
  const [launching, setLaunching] = useState(false)
  const memory = useRef<Record<string, string>>({})
  const panel = useRef<HTMLDivElement>(null)
  const shows = catalog.tv.filter((item) => item.enabled)
  const games = catalog.games.filter((item) => item.enabled)
  const show = shows.find((item) => item.id === selected?.id)
  const history = new Map<string, Progress>()
  for (const entry of catalog.history) {
    if (!history.has(entry.id) && shows.some((t) => t.id === entry.id)) history.set(entry.id, entry)
  }
  const recent = [...history.keys()].map((id) => shows.find((t) => t.id === id)!)
  const played = games.filter((game) => game.lastPlayed).sort((a, b) => b.lastPlayed! - a.lastPlayed!)
  const recommended = catalog.recommendations.filter((r) => shows.some((t) => t.id === r.id))
  const location = playing !== undefined ? "player" : page + tab
  const previousPage = useRef<Page>("main")
  function startEpisode(index: number, fromStart = false) {
    if (!show) return
    select(show)
    restart.current = fromStart
    play(index)
  }
  useEffect(() => {
    if (playing !== undefined) return
    const panelEl = panel.current!
    panelEl.scrollTop = 0
    const frame = requestAnimationFrame(() => focusFirst(memory.current[location]))
    return () => cancelAnimationFrame(frame)
  }, [location])
  useEffect(() => {
    if (playing === undefined && page === "details" && !show) setPage("main")
    if (playing === undefined && document.activeElement === document.body)
      focusFirst(memory.current[location])
  }, [catalog, playing])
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
  function back() {
    if (page === "main") setPage("exit")
    else setPage(page === "details" ? previousPage.current : "main")
  }
  useInput((key) => {
    if (key === "Escape" || key === "Backspace") {
      back()
      return true
    }
    if (key === "F2") {
      window.location.href = "/admin"
      return true
    }
    if (key === "q" || key === "e") {
      setTab((tab + (key === "q" ? 3 : 1)) % 4)
      setPage("main")
      return true
    }
    return false
  }, playing === undefined)
  function indexFor(item: TV) {
    const entry = history.get(item.id)
    const index = item.episodes.findIndex((ep) => ep.key === entry?.key)
    if (entry?.finished && index < item.episodes.length - 1) return index + 1
    return Math.max(0, index)
  }
  function open(item: TV, direct = false) {
    previousPage.current = page
    select(item)
    setPage("details")
    if (direct || item.episodes.length === 1) play(indexFor(item))
  }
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
  if (selected && playing !== undefined)
    return (
      <Player
        key={playing}
        show={selected}
        index={playing}
        restart={restart.current}
        play={(i) => {
          restart.current = false
          play(i)
        }}
        autoplay={catalog.settings.autoplay}
        close={() => {
          restart.current = false
          play(undefined)
        }}
      />
    )
  const titles = { main: "", history: "观看历史", details: show?.name, exit: "退出启动器", settings: "设置" }
  const empty = (name: string) => (
    <div className="empty">
      <Icon name={tab === 0 ? "tv" : "game"} />
      <h2>还没有{name}</h2>
      <p>在电脑或手机打开资源管理，添加{name}</p>
    </div>
  )
  return (
    <main
      className="screen home"
      onFocus={(e) => {
        if (e.target.dataset.key) memory.current[location] = e.target.dataset.key
      }}
    >
      <header>
        {page === "main" ? (
          <nav>
            {tabs.map(([icon, title], i) => (
              <button key={title} aria-current={tab === i} onClick={() => setTab(i)}>
                <Icon name={icon} />
                {title}
              </button>
            ))}
          </nav>
        ) : (
          <button className="back" onClick={back}>
            <Icon name="back" />
            {titles[page]}
          </button>
        )}
        <aside>
          <Clock />
          {page === "main" && (
            <>
              <button aria-label="设置" onClick={() => setPage("settings")}>
                <Icon name="settings" />
              </button>
              <button aria-label="退出" onClick={() => setPage("exit")}>
                <Icon name="exit" />
              </button>
            </>
          )}
        </aside>
      </header>
      <div className="panel" ref={panel}>
        {page === "main" && tab === 0 && (
          <>
            {!!recent.length && (
              <section>
                <Heading icon="history" more={() => setPage("history")}>
                  最近观看 <em>（{recent.length}）</em>
                </Heading>
                <div className="strip">
                  {recent.slice(0, 8).map((item, i) => (
                    <Card
                      key={item.id}
                      first={i === 0}
                      item={item}
                      group="recent"
                      progress={history.get(item.id)}
                      action={() => open(item, true)}
                    />
                  ))}
                </div>
              </section>
            )}
            {!!recommended.length && (
              <section>
                <Heading icon="star">推荐</Heading>
                <div className="banners">
                  {recommended.map((r, i) => {
                    const item = shows.find((t) => t.id === r.id)!
                    return (
                      <Card
                        key={r.id}
                        first={!recent.length && i === 0}
                        item={item}
                        group="banner"
                        description={r.description}
                        cover={r.cover}
                        action={() => open(item)}
                      />
                    )
                  })}
                </div>
              </section>
            )}
            {shows.length ? (
              <section>
                <Heading icon="grid">全部资源</Heading>
                <div className="posters">
                  {shows.map((item, i) => (
                    <Card
                      key={item.id}
                      first={!recent.length && !recommended.length && i === 0}
                      item={item}
                      group="poster"
                      action={() => open(item)}
                    />
                  ))}
                </div>
              </section>
            ) : (
              empty("电视资源")
            )}
          </>
        )}
        {page === "main" && tab === 1 && (
          <>
            {!!played.length && (
              <section>
                <Heading icon="history">最近游玩</Heading>
                <div className="banners">
                  {played.slice(0, 3).map((game, i) => (
                    <Card
                      key={game.id}
                      first={i === 0}
                      item={game}
                      group="banner"
                      action={() => launch(game)}
                    />
                  ))}
                </div>
              </section>
            )}
            {games.length ? (
              <section>
                <Heading icon="game">全部游戏</Heading>
                <div className="posters">
                  {games.map((game, i) => (
                    <Card
                      key={game.id}
                      first={!played.length && i === 0}
                      item={game}
                      group="poster"
                      action={() => launch(game)}
                    />
                  ))}
                </div>
              </section>
            ) : (
              empty("游戏")
            )}
          </>
        )}
        {page === "main" && tab > 1 && (
          <div className="empty">
            <Icon name={tabs[tab][0]} />
            <h2>敬请期待</h2>
          </div>
        )}
        {page === "history" && (
          <div className="posters">
            {recent.map((item, i) => (
              <Card
                key={item.id}
                first={i === 0}
                item={item}
                group="poster"
                action={() => open(item, true)}
              />
            ))}
          </div>
        )}
        {page === "details" && show && (
          <div className="detail">
            <div className="blur" style={{ backgroundImage: "url(" + show.cover + ")" }} />
            <div className="art">
              <Art name={show.name} cover={show.cover} />
            </div>
            <article>
              <h1>{show.name}</h1>
              <p>
                {show.kind} · 共 {show.episodes.length} 集
              </p>
              <p>{show.description}</p>
              <div className="actions">
                <button data-first onClick={() => startEpisode(indexFor(show))}>
                  <Icon name="play" />
                  {history.has(show.id) ? "继续播放" : "立即播放"}
                </button>
                <button onClick={() => startEpisode(0, true)}>从头播放</button>
              </div>
              <h2>选集</h2>
              <div className="episodes">
                {show.episodes.map((ep, i) => (
                  <button key={ep.key} data-key={ep.key} onClick={() => startEpisode(i)}>
                    {ep.cover && <img src={ep.cover} alt="" />}
                    <span>{ep.name}</span>
                    <Bar progress={catalog.history.find((h) => h.id === show.id && h.key === ep.key)} />
                  </button>
                ))}
              </div>
            </article>
          </div>
        )}
        {page === "exit" && (
          <div className="empty">
            <h2>确定退出启动器？</h2>
            <div className="actions">
              <button data-first onClick={back}>
                取消
              </button>
              <button onClick={() => window.desktop?.quit()}>退出</button>
            </div>
          </div>
        )}
        {page === "settings" && (
          <div className="empty">
            <button data-first onClick={() => window.desktop?.login()}>
              登录哔哩哔哩
            </button>
            <button onClick={() => (window.location.href = "/admin")}>资源管理</button>
            {catalog.addresses.map((address) => (
              <small key={address}>{address}</small>
            ))}
          </div>
        )}
      </div>
      {message && <p className="toast">{message}</p>}
    </main>
  )
}
