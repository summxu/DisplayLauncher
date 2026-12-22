import test from "node:test"
import assert from "node:assert/strict"
import { openLibrary } from "../server/database.ts"
import { episodeKey, mergeEpisodes, type TV } from "../shared/model.ts"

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
test("刷新选集保留自定义名称、推荐和进度，删除时清理关联记录", () => {
  const db = openLibrary(":memory:")
  db.saveTv(show)
  db.recommend({ id: show.id, description: "精选", rank: 2, cover: "" })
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
  assert.equal(state.recommendations.length, 1)
  assert.throws(() => db.saveTv({ ...show, episodes: [episode(1), episode(1)] }))
  assert.deepEqual(db.snapshot(), state)
  db.remove("tv", show.id)
  assert.equal(db.snapshot().history.length, 0)
  assert.equal(db.snapshot().recommendations.length, 0)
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
