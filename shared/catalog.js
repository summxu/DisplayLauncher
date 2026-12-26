export const tvStatuses = { visible: "大屏显示", temporary: "临时投放", disabled: "停用" }
export const liveStatuses = { online: "直播中", offline: "未开播", loop: "轮播中", unknown: "状态未知" }

/** @param {import("./model.ts").LiveRoom} room @returns {import("./model.ts").CastPlaylist} */
export function livePlaylist(room) {
  const { id, name, title, url, cover } = room
  return { id, name, live: true, index: 0, episodes: [{ key: id, name: title, url, cover, duration: 0 }] }
}

export function biliUrl(input) {
  const match = input.match(/https?:\/\/(?:[\w-]+\.)*(?:bilibili\.com|b23\.tv)\/[a-z0-9_~./?&=%+#:-]+/i)
  if (!match) throw Error("请粘贴含有哔哩哔哩链接的分享文字")
  const url = new URL(match[0].replace(/[.:]+$/, ""))
  url.protocol = "https:"
  if (url.hostname === "m.bilibili.com") url.hostname = "www.bilibili.com"
  return url.href
}

// Show links resolve to a specific video on Youku. Keep the show URL for future refreshes.
export function tvLink(input) {
  const match = input.match(/https?:\/\/(?:[\w-]+\.)*(?:bilibili\.com|b23\.tv|youku\.com)\/[a-z0-9_~./?&=%+#:-]+/i)
  if (match) {
    const url = new URL(match[0].replace(/[.:]+$/, ""))
    url.protocol = "https:"
    if (url.hostname.endsWith(".youku.com")) {
      const video = url.pathname.match(/^\/(?:v_show|video)\/id_([\w-]+(?:=|%3D){0,2})\.html\/?$/i)
      const series = /^\/alipay_video\/id_[\w-]+\.html\/?$/i.test(url.pathname)
      const share = url.hostname === "t.youku.com" && /^\/yepage\/yepage\/.+/.test(url.pathname)
      if ((["v.youku.com", "m.youku.com"].includes(url.hostname) && (video || series)) || share) {
        const id = video ? decodeURIComponent(video[1]) : undefined
        if (id) {
          url.hostname = "v.youku.com"
          url.pathname = "/v_show/id_" + id + ".html"
        }
        url.searchParams.delete("spm")
        return { platform: "youku", url: url.href, id }
      }
    } else if (url.hostname === "b23.tv" ||
      (url.hostname.endsWith(".bilibili.com") || url.hostname === "bilibili.com") &&
      /^\/(video\/(BV[\da-zA-Z]+|av\d+)|bangumi\/play\/(ss|ep)\d+|s\/video\/BV[\da-zA-Z]+)/i.test(url.pathname)) {
      return { platform: "bilibili", url: biliUrl(url.href) }
    }
  }
  throw Error("请粘贴哔哩哔哩或优酷的视频链接或分享文字")
}

// History is newest first. A finished last episode still reads N/N when replay starts at the beginning.
/** @param {import("./model.ts").TV} show @param {import("./model.ts").Progress} [last] */
export function playbackSummary(show, last) {
  if (!last) return { index: 0, label: "" }
  const count = show.episodes.length
  const current = show.episodes.findIndex((episode) => episode.key === last.key)
  if (current < 0) return { index: 0, label: "" }
  if (!last.finished && last.position <= 0) return { index: current, label: "" }
  const next = current + (last.finished ? 1 : 0)
  if (count > 1) return { index: next % count, label: Math.min(next + 1, count) + "/" + count }
  if (last.finished) return { index: 0, label: "100%" }
  if (!last.duration) return { index: 0, label: "" }
  const percent = (last.position * 100) / last.duration
  return { index: 0, label: percent < 1 ? "<1%" : Math.min(99, Math.round(percent)) + "%" }
}

/** @param {import("./model.ts").Progress[]} history */
export function latestProgress(history) {
  const latest = new Map()
  for (const entry of history) {
    if (!latest.has(entry.id)) latest.set(entry.id, entry)
  }
  return latest
}

export function episodeKey(url) {
  const source = tvLink(url)
  if (source.platform === "youku") return source.id ? "youku:" + source.id : source.url
  const link = new URL(source.url)
  const episode = link.pathname.match(/\/play\/(ep\d+)/i)
  if (episode) return episode[1]
  const video = link.pathname.match(/\/video\/(BV[\da-zA-Z]+|av\d+)/i)
  return video ? video[1] + ":" + (Number(link.searchParams.get("p")) || 1) : link.href
}

/** @param {import("./model.ts").Episode[]} previous @param {import("./model.ts").Episode[]} incoming */
export function mergeEpisodes(previous, incoming) {
  const mapped = new Map(previous.map((item) => [item.key, item]))
  const next = incoming.map((item) => {
    const old = mapped.get(item.key)
    mapped.delete(item.key)
    if (!old) return item
    // Older collections saved a whole multi-part video under its first part's key.
    const expanded = !/[?&]p=/.test(old.url) && item.name.startsWith(old.name + " · ")
    return { ...item, name: expanded ? item.name : old.name, cover: old.cover || item.cover }
  })
  return next.concat([...mapped.values()])
}
