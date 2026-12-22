import test from "node:test"
import assert from "node:assert/strict"
import { openLibrary } from "../server/database.ts"
import { DatabaseSync } from "node:sqlite"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { biliUrl, playbackSummary, episodeKey, mergeEpisodes, type TV } from "../shared/model.ts"

const url = "https://www.bilibili.com/video/BV1nJ411V7bd/"
function episode(part: number) {
  const address = url + "?p=" + part
  return { key: episodeKey(address), url: address, name: "第" + part + "集", duration: 100, cover: "" }
}
const show: TV = {
  id: "test",
  name: "示例",
  enabled: true,
  url,
  rank: 0,
  kind: "多 P",
  description: "",
  cover: "",
  episodes: [episode(1), episode(2)],
}

test("分 P、短链参数和番剧地址使用稳定的选集标识", () => {
  assert.equal(episodeKey(url + "?spm_id_from=xyz"), episode(1).key)
  assert.equal(episodeKey(url + "?p=2&t=30"), episode(2).key)
  assert.equal(episodeKey("https://www.bilibili.com/bangumi/play/ep123?t=2"), "ep123")
  assert.throws(() => episodeKey("https://bilibili.com.example.org/video/av1"))
})
test("刷新选集保留自定义名称和进度，删除时清理关联记录", () => {
  const db = openLibrary(":memory:")
  db.saveTv(show)
  db.progress({
    id: show.id,
    key: episode(1).key,
    position: 45,
    updated: 123,
    duration: 100,
    finished: false,
  })
  const episodes = mergeEpisodes([{ ...episode(1), name: "自定义" }, episode(2)], [episode(1), episode(3)])
  db.saveTv({ ...show, episodes })
  const state = db.snapshot()
  assert.deepEqual(
    state.tv[0].episodes.map((e) => e.name),
    ["自定义", "第3集", "第2集"],
  )
  assert.equal(state.history[0].position, 45)
  assert.throws(() => db.saveTv({ ...show, episodes: [episode(1), episode(1)] }))
  assert.deepEqual(db.snapshot(), state)
  db.remove("tv", show.id)
  assert.equal(db.snapshot().history.length, 0)
  db.close()
})
test("启动参数按数组保存，编辑游戏时保留游玩记录", () => {
  const db = openLibrary(":memory:")
  const game = {
    id: "g",
    mode: "exe" as const,
    name: "示例游戏",
    enabled: true,
    url: "D:\\游戏 库\\Play.exe",
    args: ["-name", "Hello world"],
    cwd: "",
    rank: 1,
    cover: "",
  }
  db.saveGame(game)
  db.played(game.id)
  db.saveGame({ ...game, name: "游戏" })
  assert.ok(db.snapshot().games[0].lastPlayed)
  assert.deepEqual(db.snapshot().games[0].args, game.args)
  db.remove("games", game.id)
  assert.equal(db.snapshot().games.length, 0)
  db.close()
})
test("手机分享文字提取链接并保留分 P", () => {
  assert.equal(
    biliUrl("【示例】复制链接：https://m.bilibili.com/video/BV1nJ411V7bd/?p=2。打开客户端"),
    url + "?p=2",
  )
  assert.equal(biliUrl("分享给你\n https://b23.tv/AbCd7，快来看看！"), "https://b23.tv/AbCd7")
  assert.throws(() => biliUrl("【没有链接】"))
})

test("整剧进度按集累计，跳集不计入，按最近一集续播", () => {
  const first = { id: show.id, key: episode(1).key, position: 100, duration: 100, finished: true, updated: 1 }
  const second = { ...first, position: 45, duration: 90, key: episode(2).key, finished: false, updated: 2 }
  assert.deepEqual(playbackSummary(show, []), { index: 0, percent: undefined })
  assert.deepEqual(playbackSummary(show, [first]), { index: 1, percent: 50 })
  assert.deepEqual(playbackSummary(show, [second]), { index: 1, percent: 25 })
  assert.deepEqual(playbackSummary(show, [second, first]), { index: 1, percent: 75 })
  assert.deepEqual(playbackSummary(show, [{ ...second, finished: true }, first]), { index: 0, percent: 100 })
})

test("旧库升级保留资源，同一链接重新投放只更新临时记录", () => {
  const dir = mkdtempSync(join(tmpdir(), "launcher-"))
  const file = join(dir, "db")
  try {
    const initial = openLibrary(file)
    initial.saveTv(show)
    initial.close()
    const legacy = new DatabaseSync(file)
    legacy.exec("DROP TABLE cast_history; PRAGMA user_version=1")
    legacy.close()
    const db = openLibrary(file)
    try {
      const item = { url, id: "temp", name: "临时", position: 30, duration: 90, updated: 1 }
      db.saveCast(item)
      db.saveCast({ ...item, id: "recast", updated: 2 })
      const state = db.snapshot()
      assert.deepEqual(state.tv, [show])
      assert.equal(state.history.length, 0)
      assert.deepEqual(
        state.casts.map((c) => c.id),
        ["recast"],
      )
    } finally {
      db.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
