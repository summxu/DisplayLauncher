import assert from "node:assert/strict"
import test from "node:test"
import { youkuProgram } from "../electron/youku.ts"
import { openLibrary } from "../server/database.ts"
import { importTv } from "../server/tv.ts"
import { episodeKey, tvLink, mergeEpisodes, castPlaylist } from "../shared/model.ts"

const sid = "feca5fe770ef4cdeba3d"
const mobile = "https://m.youku.com/alipay_video/id_" + sid + ".html"
const share = "【小猪佩奇】" + mobile + "?spm=a2h0c.8166622.PhoneSokuProgram_1.dplaybutton"
const vid = "XNjU0MjE2Mzc4MA=="
const second = "XNjU1NTE4Mzg0OA=="
const url = "https://v.youku.com/v_show/id_" + vid + ".html?s=" + sid
const row = (stage: number, value: string, title: string, showId = sid) => ({
  stage, title, videoType: "正片", img: "//m.ykimg.com/cover",
  action: { type: "JUMP_TO_VIDEO", value, extra: { showId } },
})
const items = [
  row(1, vid, "更大的房子"), row(2, second, "大房子"),
  ...Array.from({ length: 23 }, (_, i) => row(i + 3, "test" + i, "测试")),
  row(26, "XNjU1NTE4Mzg0NA==", "伦敦马拉松"),
]
const intro = { introTitle: "小猪佩奇 第十二季", showImgV: "http://m.ykimg.com/poster", desc: "简介" }
const page = {
  url, name: "当前集标题", description: "", cover: "", extra: [],
  modules: [
    { type: 20009, itemList: [intro] },
    { type: 10013, title: "选集", itemList: items.toReversed(), lastStage: 26 },
    { type: 10322, itemList: [row(1, "recommend", "推荐")] },
  ],
}

test("优酷分享文字、手机单集和桌面播放地址规范化，拒绝非播放页", () => {
  assert.equal(tvLink(share).url, mobile)
  assert.equal(tvLink(share).platform, "youku")
  assert.equal(episodeKey("https://m.youku.com/video/id_XNjU0MjE2Mzc4MA%3D%3D.html?t=10"), episodeKey(url))
  assert.equal(episodeKey(url), "youku:" + vid)
  assert.throws(() => tvLink("https://v.youku.com.invalid/v_show/id_foo.html"))
  assert.throws(() => tvLink("https://www.youku.com/"))
  assert.throws(() => tvLink("https://example.com/video/id_foo.html"))
  assert.throws(() => tvLink("https://live.bilibili.com/1"))
})

test("按正片序号解析 26 集，排除其它季、预告、重复和推荐视频", () => {
  const result = youkuProgram({
    ...page,
    extra: [
      items[0], row(27, "wrong", "其他季", "other"),
      { ...row(28, "trailer", "预告"), videoType: "预告" },
      { ...row(29, "clip", "片段"), episodeInfo: { isZp: false } },
    ],
  })
  assert.equal(result.name, intro.introTitle)
  assert.equal(result.cover, "https://m.ykimg.com/poster")
  assert.equal(result.description, intro.desc)
  assert.equal(result.episodes.length, 26)
  assert.equal(result.episodes[0].name, "第 1 集 更大的房子")
  assert.equal(result.episodes[0].url, url)
  assert.equal(result.episodes[25].name, "第 26 集 伦敦马拉松")
  assert.equal(result.warning, "")
})

test("单视频回退、分页补全、缺集提醒和验证页处理", () => {
  const movie = youkuProgram({ ...page, modules: [] })
  assert.equal(movie.episodes[0].key, episodeKey(url))
  assert.equal(movie.episodes.length, 1)
  const partial = { ...page, modules: [{ type: 10013, itemList: items.slice(0, 2), lastStage: 26 }] }
  assert.ok(youkuProgram(partial).warning)
  assert.equal(youkuProgram({ ...partial, extra: items.slice(2) }).warning, "")
  assert.throws(() => youkuProgram({ ...page, modules: [], name: "请验证后继续" }))
  assert.throws(() => youkuProgram({ ...page, url: mobile }))
})

test("优酷导入、续播、投放和刷新沿用电视资源，保留手动名称和历史", async (t) => {
  const library = openLibrary(":memory:")
  t.after(() => library.close())
  const result = youkuProgram(page)
  const parse = async () => result
  const cover = async () => ""
  const temp = await importTv(library, share, "temporary", parse, cover)
  assert.equal(temp.episodes.length, 26)
  const ep = result.episodes[1]
  const cast = castPlaylist({ id: temp.id, name: "", url: ep.url + "&t=27" }, result)
  assert.equal(cast.index, 1)
  assert.equal(new URL(cast.episodes[1].url).searchParams.get("t"), "27")
  library.progress({ id: temp.id, key: ep.key, position: 78, duration: 300, updated: 100, finished: false })
  const permanent = await importTv(library, url, "visible", parse, cover)
  assert.equal(permanent.id, temp.id)
  const show = library.snapshot(true).tv[0]
  show.episodes[1].name = "手动名称"
  library.saveTv({ ...show, episodes: mergeEpisodes(show.episodes, result.episodes) })
  const saved = library.snapshot()
  assert.equal(saved.tv.length, 1)
  assert.equal(saved.tv[0].episodes[1].name, "手动名称")
  assert.equal(saved.history[0].position, 78)
  assert.equal(saved.history[0].key, ep.key)
})

