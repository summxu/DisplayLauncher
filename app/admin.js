import { createElement as h, Fragment, useEffect, useState } from "react"
import {
  mergeEpisodes,
  tvLink,
  latestProgress,
  liveStatuses,
  playbackSummary,
  tvStatuses,
} from "../shared/catalog.js"

const sections = {
  "": "概览",
  tv: "电视资源",
  games: "游戏资源",
  live: "直播资源",
}
const base = { id: "", name: "", url: "", cover: "" }
const newTV = { ...base, status: "visible", description: "", episodes: [], kind: "单集" }
const newGame = { ...base, enabled: true, mode: "exe", args: [], cwd: "" }
async function post(path, value) {
  const response = await fetch("/api/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(value),
  })
  const data = await response.json()
  if (!response.ok) throw Error(data.error)
  return data
}

function Cover({ src, update }) {
  const [busy, setBusy] = useState(false)
  return h(
    "div",
    { className: "upload" },
    src && h("img", { src, referrerPolicy: "no-referrer", alt: "封面" }),
    h(
      "label",
      { className: "button" },
      busy ? "正在上传…" : src ? "更换封面" : "上传封面",
      h("input", {
        hidden: true,
        type: "file",
        accept: "image/png,image/jpeg,image/gif,image/webp,image/avif",
        disabled: busy,
        onChange: (e) => {
          const file = e.target.files?.[0]
          if (!file) return
          const reader = new FileReader()
          setBusy(true)
          reader.onload = async () => {
            try {
              update((await post("cover", { cover: reader.result })).cover)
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
        },
      }),
    ),
    src && h("button", { type: "button", onClick: () => update("") }, "移除"),
  )
}

function Editor({ title, save, children }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  async function submit(e) {
    e.preventDefault()
    if (e.currentTarget.querySelector(".upload input:disabled")) {
      setError("封面正在上传，请稍后保存")
      return
    }
    setBusy(true)
    try {
      await save()
      location.assign("/admin/" + location.pathname.split("/")[2])
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy(false)
    }
  }
  return h(
    "form",
    { onSubmit: submit },
    h("h1", null, title),
    h("fieldset", { disabled: busy }, children),
    error && h("p", { role: "alert" }, error),
    h(
      "footer",
      null,
      h(
        "button",
        { type: "button", onClick: () => location.assign("/admin/" + location.pathname.split("/")[2]) },
        "取消",
      ),
      h("button", { className: "primary", disabled: busy }, busy ? "保存中…" : "保存"),
    ),
  )
}

function TvEditor({ initial }) {
  const [tv, set] = useState(initial)
  const [busy, parsing] = useState(false)
  const [notice, message] = useState("")
  function change(patch) {
    set((old) => ({ ...old, ...patch }))
  }
  const episodes = tv.episodes
  async function parse() {
    parsing(true)
    message("")
    try {
      const result = await post("parse", { url: tv.url })
      change({
        url: tvLink(tv.url).url,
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
  function move(index, step) {
    const next = [...episodes]
    next.splice(index + step, 0, ...next.splice(index, 1))
    change({ episodes: next })
  }
  return h(
    Editor,
    {
      title: tv.id ? "编辑电视资源" : "添加电视资源",
      save: async () => {
        if (busy) throw Error("请等待解析完成")
        const list = episodes.length
          ? episodes
          : [{ url: tv.url, name: tv.name, cover: tv.cover, duration: 0 }]
        await post("tv", { ...tv, episodes: list, needsParse: false })
      },
    },
    h("label", { htmlFor: "tv-url" }, "视频地址"),
    h(
      "div",
      { className: "row" },
      h("input", {
        id: "tv-url",
        type: "text",
        required: true,
        placeholder: "粘贴哔哩哔哩或优酷视频链接、手机分享文字",
        value: tv.url,
        disabled: busy,
        onChange: (e) => change({ url: e.target.value }),
      }),
      h(
        "button",
        { className: "primary", type: "button", disabled: busy || !tv.url, onClick: parse },
        busy ? "解析中…" : tv.id ? "刷新选集" : "解析",
      ),
    ),
    busy && h("p", { role: "status" }, "正在读取视频信息，如大屏提示验证，请按页面提示完成。"),
    notice && h("p", { role: "status" }, notice),
    h(
      "fieldset",
      { disabled: busy },
      h(Cover, { src: tv.cover, update: (cover) => change({ cover }) }),
      h(
        "label",
        null,
        "名称",
        h("input", { required: true, value: tv.name, onChange: (e) => change({ name: e.target.value }) }),
      ),
      h(
        "label",
        null,
        "简介",
        h("textarea", {
          rows: 3,
          value: tv.description,
          onChange: (e) => change({ description: e.target.value }),
        }),
      ),
      h(
        "div",
        { className: "row" },
        h(
          "label",
          null,
          "资源类型",
          h("input", { value: tv.kind, onChange: (e) => change({ kind: e.target.value }) }),
        ),
        h(
          "label",
          null,
          "资源状态",
          h(StatusSelect, { status: tv.status, change: (status) => change({ status }) }),
        ),
      ),
      h("h2", null, "选集（", episodes.length, "）"),
      episodes.map((ep, index) =>
        h(
          "div",
          { className: "row episode", key: index },
          h("span", null, index + 1),
          h("input", {
            "aria-label": "选集名称",
            required: true,
            value: ep.name,
            onChange: (e) =>
              change({
                episodes: episodes.map((row, i) => (i === index ? { ...row, name: e.target.value } : row)),
              }),
          }),
          h("input", {
            "aria-label": "选集地址",
            required: true,
            className: "episode-url",
            value: ep.url,
            onChange: (e) =>
              change({
                episodes: episodes.map((row, i) => (i === index ? { ...row, url: e.target.value } : row)),
              }),
          }),
          h("button", { type: "button", disabled: !index, onClick: () => move(index, -1) }, "↑"),
          h(
            "button",
            { type: "button", disabled: index === episodes.length - 1, onClick: () => move(index, 1) },
            "↓",
          ),
          h(
            "button",
            { type: "button", onClick: () => change({ episodes: episodes.filter((_, i) => i !== index) }) },
            "删除",
          ),
        ),
      ),
      h(
        "button",
        {
          type: "button",
          onClick: () =>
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
            }),
        },
        "＋ 添加选集",
      ),
    ),
  )
}

function GameEditor({ initial }) {
  const [game, set] = useState(initial)
  const [args, update] = useState(game.args.join("\n"))
  function change(patch) {
    set((old) => ({ ...old, ...patch }))
  }
  return h(
    Editor,
    {
      title: game.id ? "编辑游戏" : "添加游戏",
      save: () => post("games", { ...game, args: args.split("\n").filter(Boolean) }),
    },
    h(Cover, { src: game.cover, update: (cover) => change({ cover }) }),
    h(
      "label",
      null,
      "名称",
      h("input", { required: true, value: game.name, onChange: (e) => change({ name: e.target.value }) }),
    ),
    h(
      "label",
      null,
      "启动类型",
      h(
        "select",
        { value: game.mode, onChange: (e) => change({ mode: e.target.value }) },
        h("option", { value: "exe" }, "Windows 程序"),
        h("option", { value: "uri" }, "协议链接"),
      ),
    ),
    h(
      "label",
      null,
      "启动地址",
      h("input", {
        required: true,
        placeholder: game.mode === "exe" ? "D:\\Games\\Example.exe" : "steam://rungameid/123456",
        value: game.url,
        onChange: (e) => change({ url: e.target.value }),
      }),
    ),
    game.mode === "exe" &&
      h(
        Fragment,
        null,
        h(
          "label",
          null,
          "参数（每行一个，路径含空格时直接填写）",
          h("textarea", {
            rows: 4,
            placeholder: "-fullscreen\n-width\n1920",
            value: args,
            onChange: (e) => update(e.target.value),
          }),
        ),
        h(
          "label",
          null,
          "工作目录",
          h("input", {
            placeholder: "默认使用程序所在目录",
            value: game.cwd,
            onChange: (e) => change({ cwd: e.target.value }),
          }),
        ),
      ),
    h(
      "label",
      { className: "check" },
      h("input", {
        type: "checkbox",
        checked: game.enabled,
        onChange: (e) => change({ enabled: e.target.checked }),
      }),
      "启用",
    ),
  )
}

function StatusSelect({ status, change, disabled }) {
  return h(
    "select",
    {
      "aria-label": "资源状态",
      value: status,
      className: "tv-status " + status,
      disabled,
      onChange: (e) => change(e.target.value),
    },
    Object.entries(tvStatuses).map(([key, title]) => h("option", { key, value: key }, title)),
  )
}

function TvResources({ tv, history, remove }) {
  const [url, setUrl] = useState("")
  const [busy, setBusy] = useState("")
  const [notice, setNotice] = useState("")
  const [error, setError] = useState("")
  const latest = latestProgress(history)
  async function run(key, action, message) {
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
  function add(status) {
    return run(
      status,
      async () => {
        await post("tv/import", { url, status })
        setUrl("")
      },
      status === "visible" ? "已加入大屏" : "已发送到大屏",
    )
  }
  return h(
    Fragment,
    null,
    h(
      "div",
      { className: "row" },
      h("h1", null, "电视资源"),
      h("a", { className: "button", href: "/admin/tv/new" }, "手动添加"),
    ),
    h(
      "section",
      { className: "tv-list" },
      !tv.length && h("p", null, "暂无电视资源"),
      tv.map((show) => {
        const last = latest.get(show.id)
        const { label } = playbackSummary(show, last)
        return h(
          "div",
          { key: show.id, className: "row entry" },
          show.cover && h("img", { src: show.cover, referrerPolicy: "no-referrer", alt: "" }),
          h(
            "div",
            { className: "resource-name" },
            h("b", null, show.name),
            h(
              "small",
              null,
              show.episodes.length === 1 ? "单集" : show.episodes.length + " 集",
              label && " · " + label,
              last &&
                " · " +
                  new Date(last.updated).toLocaleString("zh-CN", {
                    timeZone: "Asia/Shanghai",
                    hour12: false,
                  }),
            ),
          ),
          h(
            "div",
            { className: "row tv-actions" },
            h(StatusSelect, {
              status: show.status,
              disabled: !!busy,
              change: (status) =>
                run(show.id, () => post("tv/status", { id: show.id, status }), "状态已更新"),
            }),
            h(
              "button",
              {
                disabled: !!busy || show.status === "disabled",
                onClick: () => run(show.id, () => post("cast", { id: show.id }), "已发送到大屏"),
              },
              "投放",
            ),
            h("a", { className: "button", href: "/admin/tv/" + show.id }, "编辑"),
            h("button", { className: "remove", disabled: !!busy, onClick: () => remove(show.id) }, "删除"),
          ),
        )
      }),
    ),
  )
}

function LiveResources({ live, remove }) {
  const [url, setUrl] = useState("")
  const [busy, setBusy] = useState("")
  const [notice, setNotice] = useState("")
  const [error, setError] = useState("")
  async function submit(id) {
    setBusy(id || "add")
    setNotice("")
    setError("")
    try {
      if (id) {
        await post("live/cast", { id })
        setNotice("已发送到大屏")
      } else {
        const result = await post("live", { url })
        setUrl("")
        setNotice(live.some((room) => room.id === result.id) ? "直播间已更新" : "直播间已加入大屏")
      }
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy("")
    }
  }
  return h(
    Fragment,
    null,
    h("h1", null, "直播资源"),
    h(
      "form",
      {
        className: "quick-tv",
        onSubmit: (event) => {
          event.preventDefault()
          void submit()
        },
      },
      h(
        "div",
        { className: "row" },
        h("input", {
          "aria-label": "B 站直播间链接",
          placeholder: "粘贴 B 站直播间链接或手机分享文字",
          value: url,
          disabled: !!busy,
          onChange: (event) => setUrl(event.target.value),
        }),
        h(
          "button",
          { className: "primary", disabled: !!busy || !url.trim() },
          busy === "add" ? "解析中…" : "加入大屏",
        ),
      ),
      notice && h("p", { role: "status" }, notice),
      error && h("p", { role: "alert" }, error),
    ),
    h(
      "section",
      null,
      !live.length && h("p", null, "暂无直播资源"),
      live.map((room) =>
        h(
          "div",
          { key: room.id, className: "row entry live-entry" },
          room.cover && h("img", { src: room.cover, referrerPolicy: "no-referrer", alt: "" }),
          h(
            "div",
            { className: "resource-name" },
            h("b", null, room.name),
            h("small", null, room.id, " · ", room.title),
          ),
          h("span", { className: "live-status " + room.status }, liveStatuses[room.status]),
          h(
            "button",
            { disabled: !!busy || room.status === "offline", onClick: () => submit(room.id) },
            "投放",
          ),
          h("button", { className: "remove", disabled: !!busy, onClick: () => remove(room.id) }, "删除"),
        ),
      ),
    ),
  )
}

export default function Admin({ catalog: data, pathname }) {
  const [, , section = "", id] = pathname.split("/")
  useEffect(() => {
    function back(event) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
      if (event.key !== "Escape" && event.key !== "Backspace") return
      const target = event.target
      if (event.isComposing || target.isContentEditable || target.closest?.("input,textarea,select")) return
      event.preventDefault()
      if (!event.repeat) location.assign(id ? "/admin/" + section : section ? "/admin" : "/")
    }
    window.addEventListener("keydown", back)
    return () => window.removeEventListener("keydown", back)
  }, [id, section])
  const { tv, games, history } = data
  const entries = section === "tv" ? tv : games
  async function remove(id) {
    if (!confirm("确定删除此条目？")) return
    try {
      await post("remove", { type: section, id })
    } catch (err) {
      alert(String(err))
    }
  }
  function content() {
    if (section === "live") return h(LiveResources, { live: data.live, remove })
    if (!section)
      return h(
        Fragment,
        null,
        h("h1", null, "资源概览"),
        h(
          "div",
          { className: "stats" },
          ["tv", "games", "live"].map((key) =>
            h("a", { key, href: "/admin/" + key }, sections[key], h("strong", null, data[key].length)),
          ),
        ),
        h(
          "section",
          null,
          h("h2", null, "局域网管理地址"),
          data.addresses.length
            ? data.addresses.map((url) => h("p", { key: url }, url))
            : h("p", null, "请连接局域网"),
        ),
      )
    if (id && id !== "new" && !entries.some((item) => item.id === id)) return h("p", null, "资源不存在")
    if (id && section === "tv") return h(TvEditor, { initial: tv.find((t) => t.id === id) || newTV })
    if (section === "tv") return h(TvResources, { tv, history, remove })
    if (id && section === "games")
      return h(GameEditor, { initial: games.find((g) => g.id === id) || newGame })
    return h(
      Fragment,
      null,
      h(
        "div",
        { className: "row" },
        h("h1", null, sections[section]),
        h("a", { className: "button primary", href: pathname.replace(/\/$/, "") + "/new" }, "＋ 添加"),
      ),
      h(
        "section",
        null,
        !games.length && h("p", null, "暂无", sections[section]),
        games.map((item) =>
          h(
            "div",
            { className: "row entry", key: item.id },
            item.cover && h("img", { src: item.cover, alt: "" }),
            h("b", null, item.name, " ", !item.enabled && "（停用）"),
            h("a", { className: "button", href: "/admin/" + section + "/" + item.id }, "编辑"),
            h("button", { className: "remove", onClick: () => remove(item.id) }, "删除"),
          ),
        ),
      ),
    )
  }
  return h(
    "main",
    { className: "admin" },
    h(
      "header",
      null,
      h(
        "nav",
        null,
        Object.entries(sections).map(([key, title]) =>
          h("a", { key, "aria-current": section === key, href: "/admin/" + key }, title),
        ),
      ),
    ),
    h("article", { key: pathname }, content()),
  )
}
