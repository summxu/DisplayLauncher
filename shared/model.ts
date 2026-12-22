export type Item = {
  id: string
  name: string
  cover: string
  rank: number
  enabled: boolean
  url: string
}
export type Episode = {
  key: string
  name: string
  url: string
  cover: string
  duration: number
}
export type TV = Item & {
  kind: string
  description: string
  episodes: Episode[]
}
export type Game = Item & {
  mode: "exe" | "uri"
  args: string[]
  cwd: string
  lastPlayed?: number
}
export type Cast = { id: string; url: string; name: string }
export type CastPlaylist = Pick<TV, "id" | "name" | "episodes"> & { index: number }
export type CastHistory = Cast & { updated: number; position: number; duration: number }
export type Account = { name: string; avatar: string }
export type LoginState =
  | { status: "waiting"; url: string }
  | { status: "scanned" | "expired" | "error" | "success" }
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
  casts: CastHistory[]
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
export type Playback = { id: string; key: string; cast?: Cast }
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
  if (!match) throw Error("请粘贴含有哔哩哔哩视频链接的分享文字")
  const url = new URL(match[0].replace(/[.:]+$/, ""))
  url.protocol = "https:"
  if (url.hostname === "m.bilibili.com") url.hostname = "www.bilibili.com"
  return url.href
}

export function playbackSummary(show: TV, records: Progress[]) {
  const seen = new Map(records.map((record) => [record.key, record]))
  const last = records[0]
  const lastIndex = show.episodes.findIndex((ep) => ep.key === last?.key)
  let index = Math.max(0, lastIndex)
  if (last?.finished) index = (index + 1) % show.episodes.length
  if (!last) return { index, percent: undefined }
  let watched = 0
  for (const episode of show.episodes) {
    const record = seen.get(episode.key)
    if (record?.finished) watched++
    else if (record?.duration) watched += Math.min(1, Math.max(0, record.position / record.duration))
  }
  const progress = (watched * 100) / show.episodes.length
  const percent =
    watched === show.episodes.length
      ? 100
      : progress > 0 && progress < 1
        ? "<1"
        : Math.min(99, Math.round(progress))
  return { index, percent }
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
  const start = new URL(url).searchParams.get("t") || new URL(parsed?.resolvedUrl || url).searchParams.get("t")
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
