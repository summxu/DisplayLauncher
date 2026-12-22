import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { openLibrary } from "../server/database.ts"
import { parseLive, refreshLive } from "../server/live.ts"

const link = "https://live.bilibili.com/8178490"
const share = "【过4.0主线-哔哩哔哩直播】 https://b23.tv/n0DFmc5"
function api(live_status: number): typeof fetch {
  return async (input, init) => {
    const url = new URL(String(input))
    if (url.hostname === "b23.tv") {
      assert.equal(init?.redirect, "manual")
      return Response.redirect("https://live.bilibili.com/3941171?share_from=live", 302)
    }
    assert.equal(url.hostname, "api.live.bilibili.com")
    if (url.pathname.endsWith("/get_anchor_in_room"))
      return Response.json({ code: 0, data: { info: { uname: "主播" } } })
    const room_id = Number(url.searchParams.get("room_id"))
    return Response.json({
      code: 0,
      data: { room_id, title: "节目", user_cover: "//i0.hdslb.com/cover.jpg", live_status },
    })
  }
}

test("直播间直链、分享文本和短链只保存规范房间地址", async () => {
  const room = await parseLive(link + "/?live_from=86001&spm_id_from=333.1387.0.0", api(1))
  assert.deepEqual(room, {
    id: "8178490",
    url: link,
    name: "主播",
    title: "节目",
    cover: "https://i0.hdslb.com/cover.jpg",
    status: "online",
  })
  assert.equal((await parseLive("https://live.bilibili.com/3986042?hotRank=0&session_id=x", api(0))).id, "3986042")
  assert.equal((await parseLive(share, api(1))).url, "https://live.bilibili.com/3941171")
})

test("拒绝非直播间地址、无效短链和不存在的房间", async () => {
  await assert.rejects(parseLive("https://www.bilibili.com/video/BV1", api(1)))
  await assert.rejects(parseLive("https://live.bilibili.com/123/abc", api(1)))
  await assert.rejects(parseLive(share, async () => Response.redirect("https://example.org/123")))
  await assert.rejects(parseLive(link, async () => Response.json({ code: -400 })))
})

test("直播状态变化才通知，轮播和查询失败都取消绿点，删除后迟到的响应不恢复房间", async () => {
  const db = openLibrary(":memory:")
  try {
    db.saveLive(await parseLive(link, api(0)))
    let changes = 0
    const refresh = (request: typeof fetch) => refreshLive(db, () => changes++, request)
    for (const code of [1, 1, 2, 0, 1]) {
      await refresh(api(code))
      assert.equal(db.snapshot(true).live[0].status, ["offline", "online", "loop"][code])
    }
    assert.equal(changes, 4)
    await refresh(async () => { throw Error("网络异常") })
    assert.equal(db.snapshot().live[0].status, "unknown")
    assert.equal(changes, 5)
    const pending = refresh(api(1))
    db.remove("live", "8178490")
    await pending
    assert.deepEqual(db.snapshot().live, [])
  } finally {
    db.close()
  }
})

test("重复添加合并，重启保留房间但重新查询开播状态", async () => {
  const dir = mkdtempSync(join(tmpdir(), "launcher-live-"))
  const path = join(dir, "launcher.db")
  try {
    const first = openLibrary(path)
    first.saveLive(await parseLive(link, api(1)))
    first.saveLive(await parseLive(link + "?from=share", api(1)))
    first.close()
    const reopened = openLibrary(path)
    const rooms = reopened.snapshot().live
    reopened.close()
    assert.equal(rooms.length, 1)
    assert.equal(rooms[0].url, link)
    assert.equal(rooms[0].status, "unknown")
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test("大屏和后台按最近观看直播排序，重启、刷新与重新添加保留记录，删除清除记录", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 100 })
  const dir = mkdtempSync(join(tmpdir(), "launcher-live-history-"))
  const path = join(dir, "launcher.db")
  let db = openLibrary(path)
  try {
    const room = await parseLive(link, api(1))
    const add = (id: string) => db.saveLive({ ...room, id, url: "https://live.bilibili.com/" + id })
    for (const id of ["1", "2", "3", "4"]) add(id)
    db.playedLive("2")
    t.mock.timers.tick(100)
    db.playedLive("3")
    await refreshLive(db, () => {}, api(0))
    add("2")
    db.close()
    db = openLibrary(path)
    for (const screenOnly of [true, false]) {
      const { live, history } = db.snapshot(screenOnly)
      assert.deepEqual(live.map((item) => item.id), ["3", "2", "1", "4"])
      assert.equal(live[0].lastPlayed, 200)
      assert.deepEqual(history, [])
    }
    t.mock.timers.tick(100)
    db.playedLive("2")
    assert.equal(db.snapshot(true).live[0].id, "2")
    db.remove("live", "2")
    db.playedLive("2")
    add("2")
    assert.deepEqual(db.snapshot().live.map((item) => item.id), ["3", "1", "4", "2"])
  } finally {
    db.close()
    rmSync(dir, { recursive: true })
  }
})
