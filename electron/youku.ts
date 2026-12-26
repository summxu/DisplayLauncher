import { episodeKey, tvLink, type Parsed, type Episode } from "../shared/model.ts"
import { setTimeout as delay } from "node:timers/promises"

type Item = {
  introTitle?: string
  showImgV?: string
  desc?: string
  title?: string
  stage?: number
  img?: string
  videoType?: string
  episodeInfo?: { isZp?: boolean }
  action?: { type?: string; value?: string; extra?: { showId?: string } }
}
type Component = {
  type: number
  title?: string
  itemList?: Item[]
  lastStage?: number
  more?: boolean
}
type Page = {
  url: string
  name: string
  cover: string
  description: string
  modules: Component[]
  extra: Item[]
  next?: string
}

function image(src = "") {
  return /^(?:https?:)?\/\/(?:[\w.-]+\.ykimg\.com|img\.alicdn\.com)\//i.test(src)
    ? src.replace(/^(?:https?:)?\/\//, "https://") : ""
}

export function youkuProgram(page: Page): Parsed {
  const { url, id } = tvLink(page.url)
  if (!id) throw Error("未找到优酷播放页，请使用视频播放链接")
  const intro = page.modules.find((m) => m.itemList?.[0]?.introTitle)?.itemList?.[0]
  const list = page.modules.find((m) => m.type === 10013 || m.title === "选集")
  const name = intro?.introTitle || page.name
  if (!name || /请验证|访问异常|页面不存在|视频已下架|视频不存在/.test(name))
    throw Error("优酷页面不可用，请在大屏完成验证或手动录入")
  const cover = image(intro?.showImgV) || image(page.cover)
  const show = new URL(url).searchParams.get("s")
  const initial = list?.itemList || []
  // A DOM fallback must not reintroduce trailers filtered out of the richer page data.
  const ids = new Set(initial.map((item) => item.action?.value))
  const records = [...initial, ...page.extra.filter((row) => !ids.has(row.action?.value))]
  const unique = new Map<string, Episode>()
  if (records.length && records.every((row) => Number(row.stage) > 0))
    records.sort((a, b) => Number(a.stage) - Number(b.stage))
  for (const row of records) {
    const action = row.action
    const vid = action?.value
    const sid = action?.extra?.showId
    if (action?.type !== "JUMP_TO_VIDEO" || !vid || !/^[\w-]+={0,2}$/.test(vid)) continue
    if ((show && sid && sid !== show) || row.episodeInfo?.isZp === false ||
      /预告|花絮|片段|剪辑|彩蛋/.test(row.videoType || "")) continue
    const link = new URL("https://v.youku.com/v_show/id_" + vid + ".html")
    const series = sid || show
    if (series) link.searchParams.set("s", series)
    const key = episodeKey(link.href)
    if (unique.has(key)) continue
    const title = row.title?.trim() || ""
    const prefix = row.stage && !/^第\s*\d+\s*[集期]/.test(title) && title !== String(row.stage)
      ? "第 " + row.stage + " 集 " : ""
    unique.set(key, {
      key, name: (prefix + title).trim() || "第 " + (unique.size + 1) + " 集",
      cover: image(row.img), url: link.href, duration: 0,
    })
  }
  const incomplete = !!list && (!unique.size || unique.size < Number(list.lastStage) ||
    (list.more && !list.lastStage && !page.extra.length) || page.next)
  const episodes = [...unique.values()]
  if (!episodes.length)
    episodes.push({ key: episodeKey(url), url, name, cover, duration: 0 })
  return {
    name, cover, description: intro?.desc || page.description,
    kind: episodes.length > 1 ? "剧集 / 综艺" : "单集",
    resolvedUrl: url, episodes,
    warning: incomplete ? "选集可能不完整，请核对后保存。" : "",
  }
}

// Executed in the official page. The initial list can include many more episodes than the visible rows.
function inspectYouku(visited: string[]): Page {
  let data = (window as Window & { __INITIAL_DATA__?: { moduleList?: { components: Component[] }[] } })
    .__INITIAL_DATA__
  if (!data?.moduleList) {
    const script = [...document.scripts].find((node) => /^\s*window\.__INITIAL_DATA__\s*=/.test(node.text))
    if (script) {
      try {
        data = JSON.parse(script.text.slice(script.text.indexOf("=") + 1).trim().replace(/;$/, ""))
      } catch {
        // A page with non-JSON bootstrap code can still expose episodes in the DOM.
      }
    }
  }
  const modules = (data?.moduleList || []).flatMap((m) => m.components || [])
    .filter((m) => m.type === 10013 || m.title === "选集" || m.itemList?.[0]?.introTitle)
  const meta = (name: string) => document.querySelector<HTMLMetaElement>(
    'meta[property="' + name + '"],meta[name="' + name + '"]')?.content || ""
  const area = document.querySelector(".anthology-container")
  const extra: Item[] = []
  for (const node of area?.querySelectorAll<HTMLElement>("[data-scm*='.video_'],a[href*='/v_show/id_']") || []) {
    const value = node.dataset.scm?.match(/\.video_([\w=-]+)/)?.[1] ||
      node.getAttribute("href")?.match(/\/v_show\/id_([\w=-]+)/)?.[1]
    if (!value || node.closest(".anthology-series-list")) continue
    const img = node.querySelector("img")
    const title = node.querySelector(".new-title")?.textContent || img?.alt || node.textContent?.trim() || ""
    extra.push({ title, img: img?.dataset.src || img?.src, action: { type: "JUMP_TO_VIDEO", value } })
  }
  const list = modules.find((m) => m.type === 10013 || m.title === "选集")
  const needsPages = !list || list.more || Number(list.lastStage) > (list.itemList?.length || 0)
  const tab = needsPages && Array.from(area?.querySelectorAll<HTMLElement>("a,button,li,span,div") || [])
    .find((el) => el.offsetWidth && /^\d+\s*[-~至]\s*\d+$/.test(el.innerText.trim()) &&
      !visited.includes(el.innerText.trim()) && !el.closest(".anthology-series-list"))
  const next = tab ? tab.innerText.trim() : undefined
  if (tab) tab.click()
  return {
    url: location.href, modules, next,
    extra: needsPages || !list?.itemList?.length ? extra : [],
    name: document.querySelector(".new-title-name .title")?.textContent?.trim() || meta("og:title"),
    description: meta("description"), cover: meta("og:image"),
  }
}

export async function parseYouku(view: Electron.BrowserWindow) {
  const web = view.webContents
  const visited: string[] = []
  const extra: Item[] = []
  for (let i = 0; i < 100; i++) {
    await delay(i ? 650 : 1000)
    // Reuse the exact window and session that requested human verification.
    while (!view.isDestroyed()) {
      if (web.isLoadingMainFrame()) {
        await delay(500)
        continue
      }
      const current = new URL(web.getURL())
      if (current.protocol !== "https:" || !current.hostname.endsWith(".youku.com"))
        throw Error("优酷分享链接未跳转到有效播放页")
      if (!/请验证|安全验证|访问异常/.test(web.getTitle()) && !current.pathname.includes("_____tmd_____")) break
      if (!view.isVisible()) {
        view.show()
        view.focus()
      }
      await delay(500)
    }
    if (view.isDestroyed()) throw Error("优酷验证已取消或超时，请重试")
    if (view.isVisible()) view.hide()
    const page: Page = await web.executeJavaScript('(' + inspectYouku + ')(' + JSON.stringify(visited) + ')')
    if (!page.modules.length && !page.extra.length && i < 4) continue
    extra.push(...page.extra)
    if (!page.next || i === 99) return youkuProgram({ ...page, extra })
    visited.push(page.next)
  }
  throw Error("优酷选集读取超时")
}
