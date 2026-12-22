import { useState, type ReactNode, type FormEvent } from "react"
import { Link, useLocation, useNavigate, useOutletContext } from "react-router"
import {
  mergeEpisodes,
  type Catalog,
  type TV,
  type Game,
  type Parsed,
  type Settings,
  type Recommendation,
} from "../shared/model"
import "./admin.css"

const sections = {
  "": "概览",
  tv: "电视资源",
  games: "游戏资源",
  recommendations: "首页推荐",
  settings: "启动器设置",
}
type Section = keyof typeof sections
const base = { id: "", name: "", url: "", enabled: true, rank: 0, cover: "" }
const newTV: TV = { ...base, description: "", episodes: [], kind: "单集" }
const newGame: Game = { ...base, mode: "exe", args: [], cwd: "" }
const newRec: Recommendation = { id: "", description: "", rank: 0, cover: "" }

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
        name: tv.name || result.name,
        cover: tv.cover || result.cover,
        kind: result.kind,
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
        await post("tv", { ...tv, episodes: list })
      }}
    >
      <label htmlFor="bili-url">B 站地址</label>
      <div className="row">
        <input
          id="bili-url"
          type="url"
          required
          placeholder="https://www.bilibili.com/video/…"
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
          <Order item={tv} change={change} />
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
              type="url"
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
function Order({
  item,
  change,
}: {
  item: { rank: number; enabled: boolean }
  change: (patch: Partial<typeof item>) => void
}) {
  return (
    <>
      <label>
        排序（小值优先）
        <input type="number" value={item.rank} onChange={(e) => change({ rank: Number(e.target.value) })} />
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={item.enabled}
          onChange={(e) => change({ enabled: e.target.checked })}
        />
        启用
      </label>
    </>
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
      <div className="row">
        <Order item={game} change={change} />
      </div>
    </Editor>
  )
}
function Recommend({ initial, tv }: { initial: Recommendation; tv: TV[] }) {
  const [rec, set] = useState(initial)
  return (
    <Editor title={rec.id ? "编辑推荐" : "添加推荐"} save={() => post("recommendations", rec)}>
      <label>
        电视资源
        <select
          required
          value={rec.id}
          disabled={!!initial.id}
          onChange={(e) => set({ ...rec, id: e.target.value })}
        >
          <option value="">请选择资源</option>
          {tv.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      <label>横版封面（默认使用资源封面）</label>
      <Cover src={rec.cover} update={(cover) => set((old) => ({ ...old, cover }))} />
      <label>
        推荐描述
        <input value={rec.description} onChange={(e) => set({ ...rec, description: e.target.value })} />
      </label>
      <label>
        排序（小值优先）
        <input
          type="number"
          value={rec.rank}
          onChange={(e) => set({ ...rec, rank: Number(e.target.value) })}
        />
      </label>
    </Editor>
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
  const { tv, games, recommendations, settings } = data
  const entries =
    section === "tv"
      ? tv
      : section === "games"
        ? games
        : recommendations.map((r) => {
            const item = tv.find((t) => t.id === r.id)
            return { ...r, name: item?.name, cover: r.cover || item?.cover, enabled: item?.enabled }
          })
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
    if (!section)
      return (
        <>
          <h1>资源概览</h1>
          <div className="stats">
            {(["tv", "games", "recommendations"] as const).map((key) => (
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
    if (id && section === "games") return <GameEditor initial={games.find((g) => g.id === id) || newGame} />
    if (id && section === "recommendations")
      return (
        <Recommend
          initial={recommendations.find((r) => r.id === id) || newRec}
          tv={tv.filter((item) => item.id === id || !recommendations.some((r) => r.id === item.id))}
        />
      )
    return (
      <>
        <div className="row">
          <h1>{sections[section]}</h1>
          <Link className="button primary" to={pathname.replace(/\/$/, "") + "/new"}>
            ＋ 添加
          </Link>
        </div>
        <section>
          {!entries.length && <p>暂无{sections[section]}</p>}
          {entries.map((item) => (
            <div className="row entry" key={item.id}>
              <span>{item.rank}</span>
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
        <a href="/">‹ 返回大屏</a>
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
