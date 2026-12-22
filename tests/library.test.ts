import test from "node:test"
import assert from "node:assert/strict"
import { openLibrary } from "../server/database.ts"
import { importTv } from "../server/tv.ts"
import { DatabaseSync } from "node:sqlite"
import { mkdtempSync, readdirSync, rmSync } from "node:fs"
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
  status: "visible",
  url,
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
test("前后台按各资源最后播放或游玩时间倒序，旧排序值无效，未使用的保留添加顺序", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 100 })
  const db = openLibrary(":memory:")
  try {
    for (const [rank, id] of ["first", "second", "third", "fourth"].entries()) {
      const tv = { ...show, id, rank: -rank }
      const game = {
        id,
        name: id,
        rank: -rank,
        mode: "uri" as const,
        url: "steam://test",
        enabled: true,
        cwd: "",
        args: [],
        cover: "",
      }
      db.saveTv(tv)
      db.saveGame(game)
    }
    const entry = {
      id: "second",
      key: episode(1).key,
      position: 10,
      updated: 100,
      duration: 100,
      finished: false,
    }
    db.progress(entry)
    db.progress({ ...entry, id: "third", updated: 200 })
    db.played("second")
    t.mock.timers.tick(100)
    db.played("third")
    for (const screenOnly of [true, false]) {
      const { tv, games } = db.snapshot(screenOnly)
      for (const items of [tv, games]) {
        assert.deepEqual(
          items.map((item) => item.id),
          ["third", "second", "first", "fourth"],
        )
        assert.ok(items.every((item) => !("rank" in item)))
      }
    }
    db.progress({ ...entry, key: episode(2).key, updated: 300 })
    t.mock.timers.tick(100)
    db.played("second")
    const { tv, games } = db.snapshot(true)
    assert.equal(tv[0].id, "second")
    assert.equal(games[0].id, "second")
    assert.equal(tv[0].episodes[0].key, episode(1).key)
  } finally {
    db.close()
  }
})
test("手机分享文字提取链接并保留分 P", () => {
  assert.equal(
    biliUrl("【示例】复制链接：https://m.bilibili.com/video/BV1nJ411V7bd/?p=2。打开客户端"),
    url + "?p=2",
  )
  assert.equal(biliUrl("分享给你\n https://b23.tv/AbCd7，快来看看！"), "https://b23.tv/AbCd7")
  assert.throws(() => biliUrl("【没有链接】"))
})

test("多 P 标签展示续播集数，末集看完后标签保留总集数，单集显示百分比", () => {
  const first = { id: show.id, key: episode(1).key, position: 100, duration: 100, finished: true, updated: 1 }
  const second = { ...first, position: 45, duration: 90, key: episode(2).key, finished: false, updated: 2 }
  assert.deepEqual(playbackSummary(show), { index: 0, label: "" })
  assert.deepEqual(playbackSummary(show, { ...second, position: 0 }), { index: 1, label: "" })
  assert.deepEqual(playbackSummary(show, { ...first, position: 1, finished: false }), {
    index: 0,
    label: "1/2",
  })
  assert.deepEqual(playbackSummary(show, first), { index: 1, label: "2/2" })
  assert.deepEqual(playbackSummary(show, second), { index: 1, label: "2/2" })
  assert.deepEqual(playbackSummary(show, { ...second, finished: true }), { index: 0, label: "2/2" })
  const single = { ...show, episodes: [episode(2)] }
  assert.equal(playbackSummary(single).label, "")
  assert.equal(playbackSummary(single, { ...second, position: 0 }).label, "")
  assert.equal(playbackSummary(single, { ...second, position: 0.1 }).label, "<1%")
  assert.equal(playbackSummary(single, second).label, "50%")
  assert.equal(playbackSummary(single, { ...second, finished: true }).label, "100%")
})

test("旧库升级保留电视、停用状态和临时投放的各集记录，重复打开不重复导入", () => {
  const dir = mkdtempSync(join(tmpdir(), "launcher-"))
  const file = join(dir, "db")
  try {
    const initial = openLibrary(file)
    initial.saveTv(show)
    initial.saveTv({ ...show, id: "disabled" })
    initial.close()
    const legacy = new DatabaseSync(file)
    legacy.exec(`UPDATE tv_resources SET data=json_set(json_remove(data,'$.status'),'$.enabled',id!='disabled');
      CREATE TABLE cast_history(url TEXT PRIMARY KEY, id TEXT NOT NULL, name TEXT NOT NULL, updated INTEGER, position REAL, duration REAL);
      PRAGMA user_version=2`)
    const add = legacy.prepare("INSERT INTO cast_history VALUES(?,?,?,?,?,?)")
    add.run(episode(1).url, "temp", "第一集", 1, 90, 90)
    add.run(episode(2).url, "temp", "第二集", 2, 30, 90)
    legacy.close()
    const db = openLibrary(file)
    try {
      const backup = readdirSync(dir).find((name) => name.endsWith(".bak"))
      assert.ok(backup)
      const previous = new DatabaseSync(join(dir, backup), { readOnly: true })
      assert.equal(previous.prepare("SELECT COUNT(*) AS n FROM cast_history").get()?.n, 2)
      previous.close()
      const state = db.snapshot()
      assert.equal(state.tv[0].status, "temporary")
      assert.equal(state.tv[0].episodes.length, 2)
      assert.deepEqual(state.tv[1], show)
      assert.equal(state.tv[2].status, "disabled")
      assert.deepEqual(
        state.history.map((h) => [h.id, h.position, h.finished]),
        [
          ["temp", 30, false],
          ["temp", 90, true],
        ],
      )
      db.setTvStatus("temp", "visible")
    } finally {
      db.close()
    }
    const reopened = openLibrary(file)
    assert.equal(reopened.snapshot().tv.length, 3)
    assert.equal(reopened.snapshot().tv[0].status, "visible")
    assert.equal(reopened.snapshot().history.length, 2)
    reopened.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("临时投放和加入大屏复用资源、选集和进度，分享时间仅在本次生效", async () => {
  const db = openLibrary(":memory:")
  try {
    const parse = async () => show
    const cover = async () => ""
    const first = await importTv(db, url + "?p=2&t=25", "temporary", parse, cover)
    assert.equal(first.index, 1)
    assert.equal(first.start, 25)
    assert.equal(first.episodes[1].url, episode(2).url)
    assert.equal(db.snapshot().tv[0].status, "temporary")
    db.progress({
      id: first.id,
      key: episode(2).key,
      position: 50,
      duration: 100,
      finished: false,
      updated: 123,
    })
    assert.deepEqual(db.snapshot(true).tv, [])
    assert.deepEqual(db.snapshot(true).history, [])
    const second = await importTv(db, url, "temporary", parse, cover)
    assert.equal(first.id, second.id)
    assert.equal(second.start, undefined)
    const saved = await importTv(db, url, "visible", parse, cover)
    assert.equal(saved.id, first.id)
    assert.equal(db.snapshot().tv.length, 1)
    assert.equal(db.snapshot().tv[0].status, "visible")
    assert.equal(db.snapshot(true).history[0].position, 50)
    assert.equal(db.snapshot().history[0].position, 50)
    db.setTvStatus(first.id, "temporary")
    db.remove("tv", first.id)
    assert.equal(db.snapshot().history.length, 0)
  } finally {
    db.close()
  }
})

test("再次投放时补齐旧记录缺失的选集，保留已有分 P 的进度", async () => {
  const db = openLibrary(":memory:")
  try {
    const cover = async () => ""
    const first = await importTv(
      db,
      episode(2).url,
      "temporary",
      async () => {
        throw Error("网络异常")
      },
      cover,
    )
    assert.equal(first.episodes.length, 1)
    db.progress({
      id: first.id,
      key: episode(2).key,
      position: 20,
      duration: 90,
      finished: false,
      updated: 101,
    })
    const next = await importTv(db, episode(1).url, "temporary", async () => show, cover)
    assert.equal(first.id, next.id)
    assert.equal(next.index, 0)
    assert.equal(next.episodes.length, 2)
    const snapshot = db.snapshot()
    assert.equal(snapshot.tv.length, 1)
    assert.equal(snapshot.history[0].position, 20)
    assert.equal(playbackSummary(snapshot.tv[0], snapshot.history[0]).index, 1)
  } finally {
    db.close()
  }
})
