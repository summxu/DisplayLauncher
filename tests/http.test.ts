import assert from "node:assert/strict"
import test from "node:test"
import { openLibrary } from "../server/database.ts"
import { serve } from "../server/http.ts"

test("大屏和资源管理直接加载生产页面，已删除的设置页面和接口返回 404", async (t) => {
  const library = openLibrary(":memory:")
  const unexpected = async () => assert.fail("不应发起解析或投放")
  const server = await serve(0, import.meta.dirname, library, unexpected, unexpected)
  t.after(() => {
    server.close()
    library.close()
  })
  const request = (path: string, init?: RequestInit) => fetch("http://127.0.0.1:" + server.port + path, init)
  const home = await (await request("/")).text()
  assert.match(home, /aria-label="登录哔哩哔哩"/)
  assert.match(home, /aria-label="登录优酷"/)
  const editor = await (await request("/admin/tv/new")).text()
  assert.match(editor, /视频地址/)
  assert.match(editor, /粘贴哔哩哔哩或优酷视频链接/)
  assert.equal(editor.match(/id="tv-url"/g)?.length, 1)
  assert.doesNotMatch(editor, /B 站地址/)
  for (const [path, title] of [
    ["/", "去登录"],
    ["/admin", "资源概览"],
    ["/admin/tv/new", "添加电视资源"],
    ["/admin/games/new", "添加游戏"],
    ["/admin/live", "直播资源"],
  ]) {
    const response = await request(path)
    assert.equal(response.status, 200, path)
    const html = await response.text()
    assert.ok(html.includes(title), path)
    assert.doesNotMatch(html, /启动器设置|\/admin\/settings?/)
    for (const [, url] of html.matchAll(/(?:src|href)="(\/(?:app|vendor)\/[^"]+)"/g)) {
      const asset = await request(url)
      assert.equal(asset.status, 200, url)
      await asset.arrayBuffer()
    }
  }
  for (const path of ["/admin/setting", "/admin/settings/", "/api/settings", "/electron/main.ts"]) {
    assert.equal((await request(path)).status, 404, path)
  }
  const removed = await request("/api/settings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  })
  assert.equal(removed.status, 404)
  for (const path of ["/api/catalog", "/api/screen"]) {
    const data = await (await request(path)).json()
    assert.deepEqual(Object.keys(data).sort(), ["addresses", "games", "history", "live", "tv"])
  }
})
