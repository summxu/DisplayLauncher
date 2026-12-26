import { tvStatuses, liveStatuses, episodeKey } from "./catalog.js"
export * from "./catalog.js"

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
export type LiveRoom = Item & { title: string; status: keyof typeof liveStatuses; lastPlayed?: number }
export type Cast = { id: string; url: string; name: string }
export type CastPlaylist = Pick<TV, "id" | "name" | "episodes"> & {
  index: number
  start?: number
  live?: boolean
}
export type Account = { name: string; avatar: string }
export type Platform = "bilibili" | "youku"
export type LoginState =
  | { status: "waiting"; url: string }
  | { status: "waiting"; image: string }
  | { status: "success"; account?: Account }
  | { status: "scanned" | "expired" | "error" | "cancelled" | "verification" }
export type Progress = {
  id: string
  key: string
  position: number
  duration: number
  updated: number
  finished: boolean
}
export type Catalog = {
  tv: TV[]
  games: Game[]
  live: LiveRoom[]
  history: Progress[]
  addresses: string[]
}
export type Parsed = Pick<TV, "name" | "cover" | "description" | "kind" | "episodes"> & {
  resolvedUrl?: string
  warning?: string
}
export type MediaState = {
  ad?: boolean
  preview?: boolean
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
export type Control = "toggle" | "seek" | "official" | "external" | "back"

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
