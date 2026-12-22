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
export type Recommendation = { id: string; rank: number; cover: string; description: string }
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
  recommendations: Recommendation[]
  history: Progress[]
  addresses: string[]
  settings: Settings
}
export type Parsed = Pick<TV, "name" | "cover" | "description" | "kind" | "episodes"> & { warning?: string }
export type MediaState = {
  position: number
  duration: number
  paused: boolean
  volume: number
  ended: boolean
  message?: string
}
export type Playback = { id: string; key: string; restart?: boolean }
export type Control = "toggle" | "seek" | "volume" | "official" | "back"
export type Desktop = {
  quit(): void
  login(): void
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
  const url = new URL(input.trim())
  if (!["http:", "https:"].includes(url.protocol) || !/(^|\.)(bilibili\.com|b23\.tv)$/.test(url.hostname))
    throw Error("请输入哔哩哔哩视频地址")
  url.protocol = "https:"
  return url.href
}

export function episodeKey(url: string) {
  const link = new URL(biliUrl(url))
  const episode = link.pathname.match(/\/play\/(ep\d+)/i)
  if (episode) return episode[1]
  const video = link.pathname.match(/\/video\/(BV[\da-zA-Z]+|av\d+)/i)
  return video ? video[1] + ":" + (Number(link.searchParams.get("p")) || 1) : link.href
}

export function mergeEpisodes(previous: Episode[], incoming: Episode[]) {
  const mapped = new Map(previous.map((item) => [item.key, item]))
  const next = incoming.map((item) => {
    const old = mapped.get(item.key)
    mapped.delete(item.key)
    return old ? { ...item, name: old.name, cover: old.cover || item.cover } : item
  })
  return next.concat([...mapped.values()])
}
