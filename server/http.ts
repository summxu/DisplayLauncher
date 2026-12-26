import { createServer, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { networkInterfaces } from "node:os"
import { readFile, mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { createHash } from "node:crypto"
import { createElement } from "react"
import { renderToString } from "react-dom/server"
import Home from "../app/home.js"
import Admin from "../app/admin.js"
import type { Library } from "./database.ts"
import {
  livePlaylist,
  playbackSummary,
  type CastPlaylist,
  type Catalog,
  type Parsed,
} from "../shared/model.ts"
import { parseLive, refreshLive } from "./live.ts"
import { importTv } from "./tv.ts"

const mime: Record<string, string> = {
  js: "text/javascript",
  css: "text/css",
  svg: "image/svg+xml",
  webp: "image/webp",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  avif: "image/avif",
  gif: "image/gif",
}
const assets = new Map([
  ["/vendor/react.js", "node_modules/react/umd/react.production.min.js"],
  ["/vendor/react-dom.js", "node_modules/react-dom/umd/react-dom.production.min.js"],
  ["/vendor/qrcode.js", "node_modules/qrcode.react/lib/esm/index.js"],
  ["/shared/catalog.js", "shared/catalog.js"],
])

function page(pathname: string, catalog: Catalog) {
  const screen = pathname === "/"
  const content = renderToString(createElement(screen ? Home : Admin, { pathname, catalog }))
  const styles = screen ? ["base", "screen", "dancer"] : ["base", "admin"]
  const data = JSON.stringify(catalog).replaceAll("<", "\\u003c")
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>DisplayLauncher</title>
  ${styles.map((name) => `<link rel="stylesheet" href="/app/${name}.css">`).join("\n  ")}
  <script type="importmap">{"imports":{"react":"/app/react.js","qrcode.react":"/vendor/qrcode.js"}}</script>
  <script defer src="/vendor/react.js"></script>
  <script defer src="/vendor/react-dom.js"></script>
  <script type="module" src="/app/root.js"></script>
</head>
<body>
  <div id="root">${content}</div>
  <script id="catalog" type="application/json">${data}</script>
</body>
</html>`
}

export async function serve(
  port: number,
  root: string,
  library: Library,
  parse: (url: string) => Promise<Parsed>,
  cast: (item: CastPlaylist) => Promise<void>,
) {
  const subscribers = new Set<ServerResponse>()
  function notify() {
    for (const res of subscribers) res.write("data: changed\n\n")
  }
  const addresses = () =>
    Object.entries(networkInterfaces())
      .sort(([a], [b]) => Number(/WLAN|Wi-Fi|无线/i.test(b)) - Number(/WLAN|Wi-Fi|无线/i.test(a)))
      .flatMap(([, nets]) => nets || [])
      .filter(
        (net) => net.family === "IPv4" && !net.internal && !/^(198\.1[89]|169\.254)\./.test(net.address),
      )
      .map((net) => "http://" + net!.address + ":" + port + "/admin")
  const catalog = (screenOnly = false) => ({ ...library.snapshot(screenOnly), addresses: addresses() })

  async function cover(input: string): Promise<string> {
    if (!input || input.startsWith("/covers/")) return input
    let referer = "https://www.bilibili.com/"
    if (!/^data:image\/(png|jpeg|webp|gif|avif);base64,/.test(input)) {
      const link = new URL(input)
      if (link.protocol !== "https:" || link.port || link.username || link.password)
        throw Error("请上传图片或使用视频平台封面")
      if (/(^|\.)ykimg\.com$/.test(link.hostname) || link.hostname === "img.alicdn.com")
        referer = "https://v.youku.com/"
      else if (!/(^|\.)(hdslb|biliimg)\.com$/.test(link.hostname))
        throw Error("请上传图片或使用哔哩哔哩、优酷封面")
    }
    const result = await fetch(input, {
      signal: AbortSignal.timeout(12000),
      redirect: "error",
      headers: { Referer: referer },
    }).catch((error) => {
      // The Youku image CDN can be temporarily unavailable even when the player works.
      // Keep the validated cover URL and retry local caching on the next save.
      if (referer === "https://v.youku.com/") return null
      throw error
    })
    if (!result) return input
    const type = result.headers.get("content-type")?.split(";")[0]
    const ext = Object.keys(mime).find(
      (key) => mime[key] === type && type.startsWith("image/") && key !== "svg",
    )
    if (!result.ok || !ext) {
      if (referer === "https://v.youku.com/") return input
      throw Error("封面下载失败，请上传图片")
    }
    const buffer = Buffer.from(await result.arrayBuffer())
    const file = createHash("sha256").update(buffer).digest("hex") + "." + ext
    await mkdir(join(root, "covers"), { recursive: true })
    await writeFile(join(root, "covers", file), buffer)
    return "/covers/" + file
  }

  const server = createServer(async (req, res) => {
    let path = ""
    try {
      path = new URL(req.url!, "http://localhost").pathname
      if (path === "/admin/casts" || path === "/admin/casts/") {
        res.writeHead(302, { Location: "/admin/tv" })
        return res.end()
      }
      if (path === "/" || /^\/admin(?:\/(?:live|(?:tv|games)(?:\/[\w-]+)?))?\/?$/.test(path)) {
        res.setHeader("Content-Type", "text/html; charset=utf-8")
        return res.end(page(path, catalog(path === "/")))
      }
      const asset = assets.get(path) ?? (/^\/app\/[\w-]+\.(js|css)$/.test(path) ? path.slice(1) : null)
      if (asset || /^\/covers\/[\w.-]+\.\w+$/.test(path)) {
        const file = asset ? join(import.meta.dirname, "..", asset) : join(root, path)
        const body = await readFile(file)
        res.writeHead(200, {
          "Content-Type": mime[path.split(".").pop()!] || "application/octet-stream",
          "Cache-Control": asset ? "no-cache" : "public,max-age=31536000,immutable",
        })
        res.end(body)
        return
      }
      if (path === "/events") {
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" })
        res.write(": connected\n\n")
        subscribers.add(res)
        res.on("close", () => subscribers.delete(res))
        return
      }
      res.setHeader("Content-Type", "application/json")
      if (path === "/api/catalog") return res.end(JSON.stringify(catalog()))
      if (path === "/api/screen") return res.end(JSON.stringify(catalog(true)))
      if (!path.startsWith("/api/") || req.method !== "POST") {
        res.statusCode = 404
        return res.end(JSON.stringify({ error: "地址不存在" }))
      }
      if (req.headers["content-type"] !== "application/json") throw Error("需要 JSON POST 请求")
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const data = JSON.parse(Buffer.concat(chunks).toString())
      let id
      switch (path) {
        case "/api/parse":
          return res.end(JSON.stringify(await parse(data.url)))
        case "/api/cover":
          return res.end(JSON.stringify({ cover: await cover(data.cover) }))
        case "/api/tv": {
          const cache = new Map<string, Promise<string>>()
          function image(url: string) {
            if (!cache.has(url)) cache.set(url, cover(url))
            return cache.get(url)!
          }
          data.cover = await image(data.cover)
          for (let i = 0; i < data.episodes.length; i += 6) {
            await Promise.all(
              data.episodes.slice(i, i + 6).map(async (ep: { cover: string }) => {
                ep.cover = await image(ep.cover).catch(() => data.cover)
              }),
            )
          }
          id = library.saveTv(data)
          break
        }
        case "/api/games":
          id = library.saveGame(data)
          break
        case "/api/live": {
          const room = await parseLive(data.url)
          library.saveLive(room)
          id = room.id
          break
        }
        case "/api/live/cast": {
          const room = library.liveRooms().find((item) => item.id === data.id)
          if (!room) throw Error("直播间已删除")
          if (room.status === "offline") throw Error("主播暂未开播")
          await cast(livePlaylist(room))
          return res.end(JSON.stringify({ ok: true }))
        }
        case "/api/tv/status":
          library.setTvStatus(data.id, data.status)
          break
        case "/api/tv/import":
        case "/api/cast": {
          if (path === "/api/cast" && data.id) {
            const { tv, history } = library.snapshot()
            const show = tv.find((item) => item.id === data.id)
            if (!show || show.status === "disabled") throw Error("资源已停用或删除")
            if (show.needsParse) {
              const refreshed = await importTv(library, show.url, show.status, parse, cover, show.id)
              show.episodes = refreshed.episodes
              show.name = refreshed.name
              notify()
            }
            const { index } = playbackSummary(
              show,
              history.find((entry) => entry.id === show.id),
            )
            await cast({ id: show.id, name: show.name, episodes: show.episodes, index })
            return res.end(JSON.stringify({ ok: true }))
          }
          const status = path === "/api/cast" ? "temporary" : data.status
          if (status !== "visible" && status !== "temporary") throw Error("无效的资源状态")
          const playlist = await importTv(library, data.url, status, parse, cover)
          notify()
          if (status === "temporary") await cast(playlist)
          return res.end(JSON.stringify({ ok: true, id: playlist.id }))
        }
        case "/api/remove":
          library.remove(data.type, data.id)
          break
        default:
          res.statusCode = 404
          return res.end(JSON.stringify({ error: "未知操作" }))
      }
      notify()
      res.end(JSON.stringify({ id }))
    } catch (error) {
      res.statusCode = path.startsWith("/api/") ? 400 : 404
      res.end(JSON.stringify({ error: String(error) }))
    }
  })
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(port, "0.0.0.0", resolve)
  })
  port = (server.address() as AddressInfo).port
  let closed = false
  let timer: ReturnType<typeof setTimeout>
  async function pollLive() {
    await refreshLive(library, notify)
    if (!closed) timer = setTimeout(pollLive, 60000)
  }
  void pollLive()
  return {
    port,
    notify,
    close() {
      closed = true
      clearTimeout(timer)
      server.close()
      server.closeAllConnections()
    },
  }
}
