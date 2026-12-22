import { biliUrl, type LiveRoom } from "../shared/model.ts"
import type { Library } from "./database.ts"

async function resolveRoom(input: string, request: typeof fetch) {
  const invalid = Error("请粘贴哔哩哔哩直播间链接或直播分享文字")
  let url = new URL(biliUrl(input))
  if (url.hostname === "b23.tv") {
    if (!/^\/[\w-]+\/?$/.test(url.pathname)) throw invalid
    const response = await request(url.origin + url.pathname, {
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
    })
    const location = response.headers.get("location")
    await response.body?.cancel()
    if (!location) throw Error("直播短链解析失败，请尝试直播间原链接")
    url = new URL(location, url)
  }
  const id = url.pathname.match(/^\/(?:h5\/)?([1-9]\d*)\/?$/)?.[1]
  if (url.hostname !== "live.bilibili.com" || !id) throw invalid
  return id
}

async function lookup(path: string, request: typeof fetch) {
  const response = await request("https://api.live.bilibili.com/" + path, {
    headers: { Referer: "https://live.bilibili.com/" },
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw Error("获取直播间信息失败，请稍后重试")
  const result = await response.json()
  if (result.code !== 0 || !result.data) throw Error(result.message || "无法获取直播间信息")
  return result.data
}

async function roomInfo(id: string, request: typeof fetch) {
  const info = await lookup("room/v1/Room/get_info?room_id=" + id, request)
  if (!Number.isSafeInteger(info.room_id) || info.room_id <= 0) throw Error("无效的直播间")
  let status: LiveRoom["status"] = "unknown"
  if (info.live_status === 1) status = "online"
  if (info.live_status === 0) status = "offline"
  if (info.live_status === 2) status = "loop"
  const cover = (info.user_cover || info.keyframe || "").replace(/^(?:http:)?\/\//, "https://")
  return {
    id: String(info.room_id),
    url: "https://live.bilibili.com/" + info.room_id,
    title: info.title?.trim() || "",
    cover: /^https:\/\/[\w.-]+\.(hdslb|biliimg)\.com\//i.test(cover) ? cover : "",
    status,
  }
}

export async function parseLive(input: string, request = fetch): Promise<LiveRoom> {
  const room = await roomInfo(await resolveRoom(input, request), request)
  const anchor = await lookup("live_user/v1/UserInfo/get_anchor_in_room?roomid=" + room.id, request)
    .catch(() => null)
  return { ...room, name: anchor?.info?.uname?.trim() || "直播间 " + room.id }
}

export async function refreshLive(library: Library, notify: () => void, request = fetch) {
  const rooms = library.liveRooms()
  for (let i = 0; i < rooms.length; i += 4) {
    const changed = await Promise.all(
      rooms.slice(i, i + 4).map(async (room) => {
        try {
          const info = await roomInfo(room.id, request)
          return library.updateLive(room, { ...room, ...info, cover: info.cover || room.cover })
        } catch {
          return library.updateLive(room, { ...room, status: "unknown" })
        }
      }),
    )
    if (changed.some(Boolean)) notify()
  }
}
