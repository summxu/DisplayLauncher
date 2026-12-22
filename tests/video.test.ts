import assert from "node:assert/strict"
import test from "node:test"
import { videoEpisodes, type VideoData } from "../electron/video.ts"
import { castPlaylist, episodeKey, mergeEpisodes, type Parsed } from "../shared/model.ts"
import { openLibrary } from "../server/database.ts"

const video: VideoData = {
  bvid: "BV1YX4y1n7Rz",
  title: "葫芦小金刚",
  pic: "",
  desc: "",
  pages: [
    { page: 1, part: "妖雾重回", duration: 1179 },
    { page: 2, part: "斗法比武", duration: 1100, first_frame: "frame" },
  ],
}
const collection: VideoData = {
  ...video,
  ugc_season: {
    title: "动画合集",
    cover: "",
    sections: [
      {
        episodes: [
          { bvid: "BVintro", title: "预告", arc: { duration: 90 } },
          { bvid: video.bvid, title: video.title, arc: { pic: "cover" }, pages: video.pages?.slice(0, 1) },
        ],
      },
      {
        episodes: [
          { bvid: "BVother", title: "下一部", pages: [{ page: 1, part: "序章" }, { page: 3 }] },
          { bvid: "BVlast", title: "片尾", page: { page: 4, duration: 30 } },
        ],
      },
    ],
  },
}
const image = (url?: string) => url || ""
const parsed: Parsed = {
  name: "动画合集",
  kind: "合集",
  cover: "",
  description: "",
  episodes: videoEpisodes(collection, image).map((ep) => ({
    ...ep,
    key: episodeKey(ep.url),
    name: ep.name || "",
    duration: ep.duration || 0,
  })),
}
const item = { id: "cast", url: "https://www.bilibili.com/video/BV1YX4y1n7Rz/", name: "临时投放" }

test("多区合集按原顺序展开每个视频的分 P，保留实际页码、标题、封面和时长", () => {
  assert.deepEqual(parsed.episodes.map((ep) => ep.key), [
    "BVintro:1", "BV1YX4y1n7Rz:1", "BV1YX4y1n7Rz:2", "BVother:1", "BVother:3", "BVlast:4",
  ])
  assert.deepEqual(parsed.episodes.map((ep) => ep.name), [
    "预告", "葫芦小金刚 · 妖雾重回", "葫芦小金刚 · 斗法比武", "下一部 · 序章", "下一部 · P3", "片尾",
  ])
  assert.deepEqual(parsed.episodes.map((ep) => ep.duration), [90, 1179, 1100, 0, 0, 30])
  assert.equal(parsed.episodes[1].cover, "cover")
  assert.equal(parsed.episodes[2].cover, "frame")
})

test("普通多 P 保留分集名，缺少视频数据时允许页面兜底解析", () => {
  const parts = videoEpisodes(video, image)
  assert.deepEqual(parts.map((ep) => ep.name), ["妖雾重回", "斗法比武"])
  assert.equal(parts[1].url, item.url + "?p=2")
  assert.deepEqual(videoEpisodes(undefined, image), [])
})

test("旧合集刷新后第一集补全分 P 标题，保留观看进度和手动命名", () => {
  const db = openLibrary(":memory:")
  try {
    const first = { ...parsed.episodes[1], url: item.url, name: video.title }
    const custom = { ...parsed.episodes[3], name: "自定义名称" }
    const show = { ...parsed, ...item, status: "visible" as const, episodes: [first, custom] }
    db.saveTv(show)
    db.progress({ id: show.id, key: first.key, position: 13, duration: 1179, updated: 1, finished: false })
    db.saveTv({ ...show, episodes: mergeEpisodes(show.episodes, parsed.episodes) })
    const { tv, history } = db.snapshot()
    assert.equal(tv[0].episodes.length, parsed.episodes.length)
    assert.equal(tv[0].episodes[1].name, "葫芦小金刚 · 妖雾重回")
    assert.equal(tv[0].episodes[3].name, custom.name)
    assert.equal(history[0].key, first.key)
    assert.equal(history[0].position, 13)
  } finally {
    db.close()
  }
})

test("投放定位到合集中的指定视频和分 P，只有起播集携带时间参数", () => {
  assert.equal(castPlaylist(item, parsed).index, 1)
  const url = item.url + "?p=2&t=30&spm_id_from=test"
  const cast = castPlaylist({ ...item, url }, parsed)
  assert.equal(cast.index, 2)
  assert.equal(cast.episodes[cast.index].url, item.url + "?p=2&t=30")
  assert.equal(cast.episodes[cast.index + 1].url, "https://www.bilibili.com/video/BVother/?p=1")
  assert.equal(parsed.episodes[2].url, item.url + "?p=2")
  const short = castPlaylist({ ...item, url: "https://b23.tv/abc" }, { ...parsed, resolvedUrl: url })
  assert.deepEqual(short, cast)
})

test("解析失败或缺少目标分 P 时仍投放原链接", () => {
  const missing = { ...item, url: item.url + "?p=8" }
  for (const data of [undefined, parsed]) {
    const cast = castPlaylist(missing, data)
    assert.equal(cast.index, 0)
    assert.equal(cast.episodes.length, 1)
    assert.equal(cast.episodes[0].url, missing.url)
    assert.equal(cast.episodes[0].key, video.bvid + ":8")
  }
})
