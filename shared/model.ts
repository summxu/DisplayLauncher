export type Item = {
  id: string
  name: string
  cover: string
  url: string
}
export type Episode = {
  key: string
  name: string
  url: string
  cover: string
  duration: number
}
export const tvStatuses = { visible: "大屏显示", temporary: "临时投放", disabled: "停用" }
export type TvStatus = keyof typeof tvStatuses
export type TV = Item & {
  status: TvStatus
  needsParse?: boolean
  kind: string
  description: string
  episodes: Episode[]
}
export type Game = Item & {
  enabled: boolean
  mode: "exe" | "uri"
  args: string[]
  cwd: string
  lastPlayed?: number
}
export const liveStatuses = { online: "直播中", offline: "未开播", loop: "轮播中", unknown: "状态未知" }
export type LiveRoom = Item & { title: string; status: keyof typeof liveStatuses; lastPlayed?: number }
export type Cast = { id: string; url: string; name: string }
export type CastPlaylist = Pick<TV, "id" | "name" | "episodes"> & { index: number; start?: number; live?: boolean }
export function livePlaylist(room: LiveRoom): CastPlaylist {
  const { id, name, title, url, cover } = room
  return { id, name, live: true, index: 0, episodes: [{ key: id, name: title, url, cover, duration: 0 }] }
}
export type Account = { name: string; avatar: string }
export type LoginState =
  { status: "waiting"; url: string } | { status: "scanned" | "expired" | "error" | "success" }
export type Progress = {
  id: string
  key: string
  position: number
  duration: number
  updated: number
  finished: boolean
}
export type Settings = { startup: boolean; bestQuality: boolean; hideDanmaku: boolean; autoplay: boolean }
export type Catalog = {
  tv: TV[]
  games: Game[]
  live: LiveRoom[]
  history: Progress[]
  addresses: string[]
  settings: Settings
}
export type Parsed = Pick<TV, "name" | "cover" | "description" | "kind" | "episodes"> & {
  resolvedUrl?: string
  warning?: string
}
export type MediaState = {
  position: number
  duration: number
  paused: boolean
  quality: string
  ready: boolean
  title?: string
  ended: boolean
  message?: string
}
export type Playback = { id: string; key: string; start?: number; live?: boolean }
export type Control = "toggle" | "seek" | "official" | "back"
export type Desktop = {
  quit(): void
  login(callback: (state: LoginState) => void): () => void
  account(): Promise<Account | null>
  onCast(callback: (item: CastPlaylist) => void): () => void
  game(id: string): Promise<void>
  play(target: Playback): Promise<void>
  control(command: Control, value?: number): void
  listen(callback: (state: MediaState) => void): () => void
}
declare global {
  interface Window {
    desktop?: Desktop
  }
}

export function biliUrl(input: string) {
  const match = input.match(/https?:\/\/(?:[\w-]+\.)*(?:bilibili\.com|b23\.tv)\/[a-z0-9_~./?&=%+#:-]+/i)
  if (!match) throw Error("请粘贴含有哔哩哔哩链接的分享文字")
  const url = new URL(match[0].replace(/[.:]+$/, ""))
  url.protocol = "https:"
  if (url.hostname === "m.bilibili.com") url.hostname = "www.bilibili.com"
  return url.href
}

// History is newest first. A finished last episode still reads N/N when replay starts at the beginning.
export function playbackSummary(show: TV, last?: Progress) {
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

export function latestProgress(history: Progress[]) {
  const latest = new Map<string, Progress>()
  for (const entry of history) {
    if (!latest.has(entry.id)) latest.set(entry.id, entry)
  }
  return latest
}

export function episodeKey(url: string) {
  const link = new URL(biliUrl(url))
  const episode = link.pathname.match(/\/play\/(ep\d+)/i)
  if (episode) return episode[1]
  const video = link.pathname.match(/\/video\/(BV[\da-zA-Z]+|av\d+)/i)
  return video ? video[1] + ":" + (Number(link.searchParams.get("p")) || 1) : link.href
}

export function castPlaylist(item: Cast, parsed?: Parsed): CastPlaylist {
  const { id, url, name } = item
  const key = episodeKey(url)
  const episodes = parsed?.episodes.slice() || []
  let index = episodes.findIndex((ep) => ep.key === key)
  if (index < 0 && parsed?.resolvedUrl) {
    const resolved = episodeKey(parsed.resolvedUrl)
    index = episodes.findIndex((ep) => ep.key === resolved)
  }
  if (index < 0 && /\/bangumi\/play\/ss\d+/i.test(url) && episodes.length) index = 0
  // Keep the original link playable if parsing failed or missed the requested part.
  if (index < 0) return { id, name, index: 0, episodes: [{ key, url, name, duration: 0, cover: "" }] }
  const start =
    new URL(url).searchParams.get("t") || new URL(parsed?.resolvedUrl || url).searchParams.get("t")
  if (start) {
    const link = new URL(episodes[index].url)
    link.searchParams.set("t", start)
    episodes[index] = { ...episodes[index], url: link.href }
  }
  return { id, name: parsed?.name || name, episodes, index }
}

export function mergeEpisodes(previous: Episode[], incoming: Episode[]) {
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
