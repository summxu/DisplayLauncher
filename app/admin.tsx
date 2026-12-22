import { useEffect, useState, type ReactNode, type FormEvent } from "react"
import { Link, useLocation, useNavigate, useOutletContext } from "react-router"
import {
  mergeEpisodes,
  type Catalog,
  type TV,
  type Game,
  type Parsed,
  type Settings,
  biliUrl,
  latestProgress,
  liveStatuses,
  playbackSummary,
  tvStatuses,
  type TvStatus,
} from "../shared/model"
import "./admin.css"

const sections = {
  "": "概览",
  tv: "电视资源",
  games: "游戏资源",
  live: "直播资源",
  settings: "启动器设置",
}
type Section = keyof typeof sections
const base = { id: "", name: "", url: "", cover: "" }
const newTV: TV = { ...base, status: "visible", description: "", episodes: [], kind: "单集" }
const newGame: Game = { ...base, enabled: true, mode: "exe", args: [], cwd: "" }

async function post<T = unknown>(path: string, value: unknown): Promise<T> {
  const response = await fetch("/api/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(value),
  })
  const data = await response.json()
  if (!response.ok) throw Error(data.error)
  return data
}

function Cover({ src, update }: { src: string; update: (src: string) => void }) {
  const [busy, setBusy] = useState(false)
  return (
    <div className="upload">
      {src && <img src={src} referrerPolicy="no-referrer" alt="封面" />}
      <label className="button">
        {busy ? "正在上传…" : src ? "更换封面" : "上传封面"}
        <input
          hidden
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp,image/avif"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (!file) return
            const reader = new FileReader()
            setBusy(true)
            reader.onload = async () => {
              try {
                update((await post<{ cover: string }>("cover", { cover: reader.result })).cover)
              } catch (err) {
                alert(String(err))
              } finally {
                setBusy(false)
              }
            }
            reader.onerror = () => {
              setBusy(false)
              alert("无法读取图片")
            }
            reader.readAsDataURL(file)
          }}
        />
      </label>
      {src && (
        <button type="button" onClick={() => update("")}>
          移除
        </button>
      )}
    </div>
  )
}

function Editor({
  title,
  save,
  children,
}: {
  title: string
  save: () => Promise<unknown>
  children: ReactNode
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const navigate = useNavigate()
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (e.currentTarget.querySelector(".upload input:disabled")) {
      setError("封面正在上传，请稍后保存")
      return
    }
    setBusy(true)
    try {
      await save()
      navigate("/admin/" + location.pathname.split("/")[2])
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form onSubmit={submit}>
      <h1>{title}</h1>
      <fieldset disabled={busy}>{children}</fieldset>
      {error && <p role="alert">{error}</p>}
      <footer>
        <button type="button" onClick={() => navigate("/admin/" + location.pathname.split("/")[2])}>
          取消
        </button>
        <button className="primary" disabled={busy}>
          {busy ? "保存中…" : "保存"}
        </button>
      </footer>
    </form>
  )
}
function TvEditor({ initial }: { initial: TV }) {
  const [tv, set] = useState(initial)
  const [busy, parsing] = useState(false)
  const [notice, message] = useState("")
  function change(patch: Partial<TV>) {
    set((old) => ({ ...old, ...patch }))
  }
  const episodes = tv.episodes
  async function parse() {
    parsing(true)
    message("")
    try {
      const result = await post<Parsed>("parse", { url: tv.url })
      change({
        url: biliUrl(tv.url),
        name: tv.name || result.name,
        cover: tv.cover || result.cover,
        kind: result.kind,
        needsParse: false,
        description: tv.description || result.description,
        episodes: mergeEpisodes(episodes, result.episodes),
      })
      message("读取到 " + result.episodes.length + " 集。" + (result.warning || "请核对后保存。"))
    } catch (error) {
      message("解析失败，可手动添加选集。" + String(error))
    } finally {
      parsing(false)
    }
  }
  function move(index: number, step: number) {
    const next = [...episodes]
    next.splice(index + step, 0, ...next.splice(index, 1))
    change({ episodes: next })
  }
  return (
    <Editor
      title={tv.id ? "编辑电视资源" : "添加电视资源"}
      save={async () => {
        if (busy) throw Error("请等待解析完成")
        const list = episodes.length
          ? episodes
          : [{ url: tv.url, name: tv.name, cover: tv.cover, duration: 0 }]
        await post("tv", { ...tv, episodes: list, needsParse: false })
      }}
    >
      <label htmlFor="bili-url">B 站地址</label>
      <div className="row">
        <input
          id="bili-url"
          type="text"
          required
          placeholder="粘贴 B 站链接或手机分享文字"
          value={tv.url}
          disabled={busy}
          onChange={(e) => change({ url: e.target.value })}
        />
        <button className="primary" type="button" disabled={busy || !tv.url} onClick={parse}>
          {busy ? "解析中…" : tv.id ? "刷新选集" : "解析"}
        </button>
      </div>
      {notice && <p role="status">{notice}</p>}
      <fieldset disabled={busy}>
        <Cover src={tv.cover} update={(cover) => change({ cover })} />
        <label>
          名称
          <input required value={tv.name} onChange={(e) => change({ name: e.target.value })} />
        </label>
        <label>
          简介
          <textarea
            rows={3}
            value={tv.description}
            onChange={(e) => change({ description: e.target.value })}
          />
        </label>
        <div className="row">
          <label>
            资源类型
            <input value={tv.kind} onChange={(e) => change({ kind: e.target.value })} />
          </label>
          <label>
            资源状态
            <StatusSelect status={tv.status} change={(status) => change({ status })} />
          </label>
        </div>
        <h2>选集（{episodes.length}）</h2>
        {episodes.map((ep, index) => (
          <div className="row episode" key={index}>
            <span>{index + 1}</span>
            <input
              aria-label="选集名称"
              required
              value={ep.name}
              onChange={(e) =>
                change({
                  episodes: episodes.map((row, i) => (i === index ? { ...row, name: e.target.value } : row)),
                })
              }
            />
            <input
              aria-label="选集地址"
              required
              className="episode-url"
              value={ep.url}
              onChange={(e) =>
                change({
                  episodes: episodes.map((row, i) => (i === index ? { ...row, url: e.target.value } : row)),
                })
              }
            />
            <button type="button" disabled={!index} onClick={() => move(index, -1)}>
              ↑
            </button>
            <button type="button" disabled={index === episodes.length - 1} onClick={() => move(index, 1)}>
              ↓
            </button>
            <button
              type="button"
              onClick={() => change({ episodes: episodes.filter((_, i) => i !== index) })}
            >
              删除
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() =>
            change({
              episodes: [
                ...episodes,
                {
                  key: "",
                  name: "第 " + (episodes.length + 1) + " 集",
                  url: episodes.length ? "" : tv.url,
                  cover: "",
                  duration: 0,
                },
              ],
            })
          }
        >
          ＋ 添加选集
        </button>
      </fieldset>
    </Editor>
  )
}

function GameEditor({ initial }: { initial: Game }) {
  const [game, set] = useState(initial)
  const [args, update] = useState(game.args.join("\n"))
  function change(patch: Partial<Game>) {
    set((old) => ({ ...old, ...patch }))
  }
  return (
    <Editor
      title={game.id ? "编辑游戏" : "添加游戏"}
      save={() => post("games", { ...game, args: args.split("\n").filter(Boolean) })}
    >
      <Cover src={game.cover} update={(cover) => change({ cover })} />
      <label>
        名称
        <input required value={game.name} onChange={(e) => change({ name: e.target.value })} />
      </label>
      <label>
        启动类型
        <select value={game.mode} onChange={(e) => change({ mode: e.target.value as Game["mode"] })}>
          <option value="exe">Windows 程序</option>
          <option value="uri">协议链接</option>
        </select>
      </label>
      <label>
        启动地址
        <input
          required
          placeholder={game.mode === "exe" ? "D:\\Games\\Example.exe" : "steam://rungameid/123456"}
          value={game.url}
          onChange={(e) => change({ url: e.target.value })}
        />
      </label>
      {game.mode === "exe" && (
        <>
          <label>
            参数（每行一个，路径含空格时直接填写）
            <textarea
              rows={4}
              placeholder={"-fullscreen\n-width\n1920"}
              value={args}
              onChange={(e) => update(e.target.value)}
            />
          </label>
          <label>
            工作目录
            <input
              placeholder="默认使用程序所在目录"
              value={game.cwd}
              onChange={(e) => change({ cwd: e.target.value })}
            />
          </label>
        </>
      )}
      <label className="check">
        <input
          type="checkbox"
          checked={game.enabled}
          onChange={(e) => change({ enabled: e.target.checked })}
        />
        启用
      </label>
    </Editor>
  )
}
function StatusSelect({
  status,
  change,
  disabled,
}: {
  status: TvStatus
  change: (status: TvStatus) => void
  disabled?: boolean
}) {
  return (
    <select
      aria-label="资源状态"
      value={status}
      className={"tv-status " + status}
      disabled={disabled}
      onChange={(e) => change(e.target.value as TvStatus)}
    >
      {Object.entries(tvStatuses).map(([key, title]) => (
        <option key={key} value={key}>
          {title}
        </option>
      ))}
    </select>
  )
}

function TvResources({
  tv,
  history,
  remove,
}: Pick<Catalog, "tv" | "history"> & { remove: (id: string) => void }) {
  const [url, setUrl] = useState("")
  const [busy, setBusy] = useState("")
  const [notice, setNotice] = useState("")
  const [error, setError] = useState("")
  const latest = latestProgress(history)
  async function run(key: string, action: () => Promise<unknown>, message: string) {
    setBusy(key)
    setNotice("")
    setError("")
    try {
      await action()
      setNotice(message)
    } catch (error) {
      setError(String(error))
    } finally {
      setBusy("")
    }
  }
  function add(status: "visible" | "temporary") {
    return run(
      status,
      async () => {
        await post("tv/import", { url, status })
        setUrl("")
      },
      status === "visible" ? "已加入大屏" : "已发送到大屏",
    )
  }
  return (
    <>
      <div className="row">
        <h1>电视资源</h1>
        <Link className="button" to="/admin/tv/new">
          手动添加
        </Link>
      </div>

      <section className="tv-list">
        {!tv.length && <p>暂无电视资源</p>}
        {tv.map((show) => {
          const last = latest.get(show.id)
          const { label } = playbackSummary(show, last)
          return (
            <div key={show.id} className="row entry">
              {show.cover && <img src={show.cover} alt="" />}
              <div className="resource-name">
                <b>{show.name}</b>
                <small>
                  {show.episodes.length === 1 ? "单集" : show.episodes.length + " 集"}
                  {label && " · " + label}
                  {last &&
                    " · " +
                      new Date(last.updated).toLocaleString("zh-CN", {
                        timeZone: "Asia/Shanghai",
                        hour12: false,
                      })}
                </small>
              </div>
              <div className="row tv-actions">
                <StatusSelect
                  status={show.status}
                  disabled={!!busy}
                  change={(status) =>
                    run(show.id, () => post("tv/status", { id: show.id, status }), "状态已更新")
                  }
                />
                <button
                  disabled={!!busy || show.status === "disabled"}
                  onClick={() => run(show.id, () => post("cast", { id: show.id }), "已发送到大屏")}
                >
                  投放
                </button>
                <Link className="button" to={"/admin/tv/" + show.id}>
                  编辑
                </Link>
                <button className="remove" disabled={!!busy} onClick={() => remove(show.id)}>
                  删除
                </button>
              </div>
            </div>
          )
        })}
      </section>
    </>
  )
}
function LiveResources({ live, remove }: Pick<Catalog, "live"> & { remove: (id: string) => void }) {
  const [url, setUrl] = useState("")
  const [busy, setBusy] = useState("")
  const [notice, setNotice] = useState("")
  const [error, setError] = useState("")
  async function submit(id?: string) {
    setBusy(id || "add")
    setNotice("")
    setError("")
    try {
      if (id) {
        await post("live/cast", { id })
        setNotice("已发送到大屏")
      } else {
        const result = await post<{ id: string }>("live", { url })
        setUrl("")
        setNotice(live.some((room) => room.id === result.id) ? "直播间已更新" : "直播间已加入大屏")
      }
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy("")
    }
  }
  return (
    <>
      <h1>直播资源</h1>
      <form
        className="quick-tv"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <div className="row">
          <input
            aria-label="B 站直播间链接"
            placeholder="粘贴 B 站直播间链接或手机分享文字"
            value={url}
            disabled={!!busy}
            onChange={(event) => setUrl(event.target.value)}
          />
          <button className="primary" disabled={!!busy || !url.trim()}>
            {busy === "add" ? "解析中…" : "加入大屏"}
          </button>
        </div>
        {notice && <p role="status">{notice}</p>}
        {error && <p role="alert">{error}</p>}
      </form>
      <section>
        {!live.length && <p>暂无直播资源</p>}
        {live.map((room) => (
          <div key={room.id} className="row entry live-entry">
            {room.cover && <img src={room.cover} referrerPolicy="no-referrer" alt="" />}
            <div className="resource-name">
              <b>{room.name}</b>
              <small>{room.id} · {room.title}</small>
            </div>
            <span className={"live-status " + room.status}>{liveStatuses[room.status]}</span>
            <button disabled={!!busy || room.status === "offline"} onClick={() => submit(room.id)}>
              投放
            </button>
            <button className="remove" disabled={!!busy} onClick={() => remove(room.id)}>
              删除
            </button>
          </div>
        ))}
      </section>
    </>
  )
}

function Preferences({ initial }: { initial: Settings }) {
  const [settings, set] = useState(initial)
  const [status, report] = useState("")
  const labels = {
    startup: "登录 Windows 后自动启动",
    hideDanmaku: "默认关闭弹幕",
    bestQuality: "优先最高可用画质",
    autoplay: "自动播放下一集",
  }
  return (
    <section>
      <h1>启动器设置</h1>
      {(Object.keys(labels) as (keyof Settings)[]).map((key) => (
        <label className="check" key={key}>
          <input
            type="checkbox"
            checked={settings[key]}
            onChange={(e) => {
              report("")
              set({ ...settings, [key]: e.target.checked })
            }}
          />
          {labels[key]}
        </label>
      ))}
      <button
        className="primary"
        onClick={() =>
          post("settings", settings)
            .then(() => report("已保存"))
            .catch((err) => report(String(err)))
        }
      >
        保存设置
      </button>
      <p role="status">{status}</p>
    </section>
  )
}
export default function Admin() {
  const data = useOutletContext<Catalog>()
  const { pathname } = useLocation()
  const [, , segment = "", id] = pathname.split("/")
  const section = segment as Section
  const navigate = useNavigate()
  useEffect(() => {
    function back(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
      if (event.key !== "Escape" && event.key !== "Backspace") return
      const target = event.target as HTMLElement
      if (event.isComposing || target.isContentEditable || target.closest?.("input,textarea,select")) return
      event.preventDefault()
      if (!event.repeat) navigate(id ? "/admin/" + section : section ? "/admin" : "/")
    }
    window.addEventListener("keydown", back)
    return () => window.removeEventListener("keydown", back)
  }, [id, section, navigate])
  const { tv, games, history, settings } = data
  const entries = section === "tv" ? tv : games
  async function remove(id: string) {
    if (!confirm("确定删除此条目？")) return
    try {
      await post("remove", { type: section, id })
    } catch (err) {
      alert(String(err))
    }
  }
  function content() {
    if (section === "settings") return <Preferences initial={settings} />
    if (section === "live") return <LiveResources live={data.live} remove={remove} />
    if (!section || !(section in sections))
      return (
        <>
          <h1>资源概览</h1>
          <div className="stats">
            {(["tv", "games", "live"] as const).map((key) => (
              <Link key={key} to={"/admin/" + key}>
                {sections[key]}
                <strong>{data[key].length}</strong>
              </Link>
            ))}
          </div>
          <section>
            <h2>局域网管理地址</h2>
            {data.addresses.length ? (
              data.addresses.map((url) => <p key={url}>{url}</p>)
            ) : (
              <p>请连接局域网</p>
            )}
          </section>
        </>
      )
    if (id && id !== "new" && !entries.some((item) => item.id === id)) return <p>资源不存在</p>
    if (id && section === "tv") return <TvEditor initial={tv.find((t) => t.id === id) || newTV} />
    if (section === "tv") return <TvResources tv={tv} history={history} remove={remove} />
    if (id && section === "games") return <GameEditor initial={games.find((g) => g.id === id) || newGame} />
    return (
      <>
        <div className="row">
          <h1>{sections[section]}</h1>
          <Link className="button primary" to={pathname.replace(/\/$/, "") + "/new"}>
            ＋ 添加
          </Link>
        </div>
        <section>
          {!games.length && <p>暂无{sections[section]}</p>}
          {games.map((item) => (
            <div className="row entry" key={item.id}>
              {item.cover && <img src={item.cover} alt="" />}
              <b>
                {item.name} {!item.enabled && "（停用）"}
              </b>
              <Link className="button" to={"/admin/" + section + "/" + item.id}>
                编辑
              </Link>
              <button className="remove" onClick={() => remove(item.id)}>
                删除
              </button>
            </div>
          ))}
        </section>
      </>
    )
  }
  return (
    <main className="admin">
      <header>
        <nav>
          {Object.entries(sections).map(([key, title]) => (
            <Link key={key} aria-current={section === key} to={"/admin/" + key}>
              {title}
            </Link>
          ))}
        </nav>
      </header>
      <article key={pathname}>{content()}</article>
    </main>
  )
}
