import { BrowserWindow } from "electron"
import { setTimeout as delay } from "node:timers/promises"
import { biliUrl, episodeKey, type Parsed, type Episode } from "../shared/model"

export const partition = "persist:bilibili"

type Entry = {
  bvid?: string
  title?: string
  id?: number
  longTitle?: string
  cover?: string
  arc?: { pic: string; duration: number }
  page?: number
  part?: string
  duration?: number
  first_frame?: string
}
type Metadata = {
  videoData?: {
    title: string
    pic: string
    desc: string
    bvid: string
    pages?: Entry[]
    ugc_season?: { title: string; cover: string; sections: { episodes: Entry[] }[] }
  }
  epList?: Entry[]
}
type Season = { title: string; cover: string; evaluate: string; total: number }
type SeasonData = {
  props?: { pageProps?: { dehydratedState?: { queries: { state: { data?: Season } }[] } } }
}

// This function is serialized into the page. Read only the published video metadata.
function inspectPage(firstPass: boolean, retries: number) {
  const meta = (name: string) =>
    document.querySelector<HTMLMetaElement>('meta[property="' + name + '"],meta[name="' + name + '"]')
      ?.content || ""
  const image = (src?: string) =>
    src && /^(https?:)?\/\//.test(src)
      ? new URL(src, location.href).href.replace(/^http:/, "https:").split("@")[0]
      : ""
  const metadata = (window as Window & { __INITIAL_STATE__?: Metadata }).__INITIAL_STATE__ || {}
  const video = metadata.videoData
  const nextData = (window as Window & { __NEXT_DATA__?: SeasonData }).__NEXT_DATA__
  const series = nextData?.props?.pageProps?.dehydratedState?.queries?.find((q) => q.state.data?.title)?.state
    .data
  const season = video?.ugc_season
  const title =
    series?.title ||
    season?.title ||
    video?.title ||
    document.querySelector("h1")?.textContent?.trim() ||
    meta("og:title") ||
    document.title.split(/[_-]哔哩/)[0]
  const items = []
  for (const section of season?.sections || []) {
    for (const entry of section.episodes || []) {
      if (entry.bvid)
        items.push({
          name: entry.title,
          url: "https://www.bilibili.com/video/" + entry.bvid + "/",
          cover: image(entry.arc?.pic),
          duration: entry.arc?.duration,
        })
    }
  }
  if (!items.length && video?.bvid) {
    for (const p of video.pages || []) {
      items.push({
        name: p.part,
        url: "https://www.bilibili.com/video/" + video.bvid + "/?p=" + p.page,
        cover: image(p.first_frame),
        duration: p.duration,
      })
    }
  }
  for (const ep of metadata.epList || []) {
    if (ep.id)
      items.push({
        name: ep.longTitle || ep.title,
        url: "https://www.bilibili.com/bangumi/play/ep" + ep.id,
        cover: image(ep.cover),
        duration: 0,
      })
  }
  const area =
    "#multi_page,.video-pod,.base-video-sections-v1,[class*='EpisodeList'],[class*='episodeList'],[class*='ep-list'],[class*='epList'],[class*='PaginatedEpList_root']"
  const panels = [...document.querySelectorAll(area)]
  const scrolling = document.querySelector<HTMLElement>("[class*='EpisodeVirtualList_scroll']")
  const header = scrolling?.closest("section")?.querySelector("header")
  const total = Number(header?.textContent?.match(/\/\s*(\d+)/)?.[1]) || series?.total || 0
  const reversed = header?.querySelector<HTMLButtonElement>("button[aria-label='切换为正序']")
  const rewind = firstPass && scrolling && (scrolling.scrollTop > 0 || !!reversed)
  if (items.length < 2 && !rewind) {
    for (const a of document.querySelectorAll<HTMLAnchorElement>("a[href]")) {
      if (scrolling && !scrolling.contains(a)) continue
      if (
        !a.closest(area) &&
        !(location.pathname.includes("/bangumi/") && a.pathname.includes("/bangumi/play/ep"))
      )
        continue
      if (a.closest("aside,[class*='recommend'],[class*='Recommend']")) continue
      if (!/\/video\/(BV|av)|\/bangumi\/play\/ep/i.test(a.pathname)) continue
      const name = a.title || a.textContent?.trim()
      items.push({
        name: name && /^\d+$/.test(name) ? "第 " + name + " 集" : name,
        url: a.href,
        cover: image(a.querySelector("img")?.src),
        duration: 0,
      })
    }
  }
  const more = panels
    .flatMap((el) => [...el.querySelectorAll<HTMLElement>("button,.expand,.more,.next,[class*='expand']")])
    .find(
      (el) =>
        el.offsetWidth &&
        /^(展开(全部)?|下一页|查看更多)$/.test(el.innerText.trim()) &&
        !el.matches(":disabled,.disabled"),
    )
  const canScroll = scrolling && scrolling.scrollHeight > scrolling.clientHeight + scrolling.scrollTop + 2
  const bounds = scrolling?.getBoundingClientRect()
  const loading =
    retries < 5 &&
    bounds &&
    Array.from(scrolling!.querySelectorAll("[class*='Skeleton']")).some((node) => {
      const rect = node.getBoundingClientRect()
      return rect.bottom > bounds.top && rect.top < bounds.bottom
    })
  if (rewind) {
    reversed?.click()
    scrolling.scrollTop = 0
  } else if (canScroll && !loading) scrolling.scrollTop += scrolling.clientHeight * 0.8
  else if (!loading) more?.click()
  return {
    name: title,
    cover: image(
      series?.cover ||
        season?.cover ||
        video?.pic ||
        meta("og:image") ||
        document.querySelector<HTMLImageElement>("img[class*='cover']")?.src,
    ),
    description: series?.evaluate || video?.desc || meta("description"),
    episodes: items,
    more: !!more || !!canScroll || !!rewind || !!loading,
    loading,
    total,
    url: location.href,
  }
}

export async function parse(input: string): Promise<Parsed> {
  // Virtual episode lists need a rendering surface to react to scrolling.
  const view = new BrowserWindow({
    show: false,
    width: 1920,
    height: 1080,
    webPreferences: { partition, backgroundThrottling: false, offscreen: true },
  })
  const web = view.webContents
  web.setFrameRate(15)
  web.setAudioMuted(true)
  web.setWindowOpenHandler(() => ({ action: "deny" }))
  const limit = setTimeout(() => {
    if (!view.isDestroyed()) view.destroy()
  }, 90000)
  try {
    await web.loadURL(biliUrl(input))
    const episodes = new Map<string, Episode>()
    let page: ReturnType<typeof inspectPage>
    let count = 0
    let retries = 0
    do {
      await delay(count ? 350 : 1500)
      page = await web.executeJavaScript(
        "(" + inspectPage.toString() + ")(" + (count === 0) + "," + retries + ")",
      )
      retries = page.loading ? retries + 1 : 0
      biliUrl(page.url)
      if (/出错啦|访问异常|安全验证|页面不存在|视频去哪了/.test(page.name))
        throw Error("页面暂不可用，请在大屏登录或手动录入")
      for (const ep of page.episodes) {
        const key = episodeKey(ep.url)
        if (!episodes.has(key))
          episodes.set(key, {
            ...ep,
            key,
            duration: ep.duration || 0,
            name: ep.name || "第 " + (episodes.size + 1) + " 集",
          })
      }
      count++
    } while (count < 200 && (page.more || (!episodes.size && count < 6)))
    if (!page.name) throw Error("未读取到视频名称，请手动录入")
    const season = page.url.includes("/bangumi/")
    const kind = season
      ? "番剧 / 影视"
      : new Set([...episodes.keys()].map((k) => k.split(":")[0])).size > 1
        ? "合集"
        : episodes.size > 1
          ? "多 P"
          : "单集"
    const warning =
      episodes.size <= 1 || page.more || episodes.size < page.total
        ? "请核对选集，未显示的内容可手动补录。"
        : ""
    if (!episodes.size) {
      const key = episodeKey(page.url)
      episodes.set(key, { key, name: page.name, url: page.url, cover: page.cover, duration: 0 })
    }
    return {
      kind,
      name: page.name,
      description: page.description,
      cover: page.cover,
      episodes: [...episodes.values()],
      warning,
    }
  } finally {
    clearTimeout(limit)
    if (!view.isDestroyed()) view.destroy()
  }
}
