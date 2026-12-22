import { randomUUID } from "node:crypto"
import { biliUrl, castPlaylist, episodeKey, mergeEpisodes, type Parsed, type TV } from "../shared/model.ts"
import type { Library } from "./database.ts"

// One link entry point for both saving to the home screen and playing immediately.
export async function importTv(
  library: Library,
  input: string,
  status: "visible" | "temporary",
  parse: (url: string) => Promise<Parsed>,
  cover: (url: string) => Promise<string>,
  refreshId?: string,
) {
  const url = biliUrl(input)
  const link = new URL(url)
  if (
    !link.hostname.endsWith("b23.tv") &&
    !/^\/(video\/(BV[\da-zA-Z]+|av\d+)|bangumi\/play\/(ss|ep)\d+|s\/video\/BV[\da-zA-Z]+)/i.test(
      link.pathname,
    )
  )
    throw Error("请使用 B 站视频、番剧或分享短链接")

  const parsed = await parse(url).catch((error) => {
    if (status === "visible" && !refreshId) throw error
    return undefined
  })
  const item = {
    id: randomUUID(),
    url,
    name: parsed?.name || link.pathname.split("/").filter(Boolean).at(-1) || url,
  }
  const playlist = castPlaylist(item, parsed)
  const target = playlist.episodes[playlist.index]
  const time = new URL(target.url).searchParams.get("t")
  const start = time !== null && Number.isFinite(Number(time)) ? Math.max(0, Number(time)) : undefined
  const image = parsed?.cover ? await cover(parsed.cover).catch(() => "") : ""
  // A shared timestamp belongs to this playback, not to every subsequent replay.
  const episodes = playlist.episodes.map((ep) => {
    const address = new URL(ep.url)
    address.searchParams.delete("t")
    return { ...ep, url: address.href, key: episodeKey(address.href) }
  })
  const { tv } = library.snapshot()
  const keys = new Set(episodes.map((ep) => ep.key))
  const targetKey = episodes[playlist.index].key
  const matches = tv.filter((show) => show.episodes.some((ep) => ep.key === targetKey))
  const existing = refreshId
    ? tv.find((show) => show.id === refreshId)
    : (matches.find((show) => show.status === status) ??
      (status === "visible" ? matches.find((show) => show.status === "temporary") : undefined) ??
      tv.find(
        (show) =>
          show.status === "temporary" && show.needsParse && show.episodes.some((ep) => keys.has(ep.key)),
      ))
  if (refreshId && (!existing || existing.status !== status)) throw Error("资源状态已变更，请重试")
  if (existing) {
    if (parsed && existing.needsParse) {
      existing.episodes = mergeEpisodes(existing.episodes, episodes)
      existing.name = parsed.name
      existing.cover ||= image
      existing.description ||= parsed.description
      existing.kind = parsed.kind
      library.saveTv({ ...existing, status, needsParse: false })
    } else if (existing.status !== status) library.setTvStatus(existing.id, status)
    const { id, name, episodes: list } = existing
    const index = list.findIndex((ep) => ep.key === targetKey)
    return { id, name, episodes: list, index: Math.max(index, 0), start }
  }
  const show: TV = {
    ...item,
    status,
    episodes,
    cover: image,
    needsParse: !parsed,
    kind: parsed?.kind || "单集",
    description: parsed?.description || "",
  }
  library.saveTv(show)
  return { ...playlist, episodes, start }
}
