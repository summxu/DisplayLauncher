import assert from "node:assert/strict"
import test from "node:test"
import { setImmediate } from "node:timers/promises"
import { login } from "../electron/login.ts"
import { readYoukuProfile, youkuLoginStep } from "../electron/youku-profile.ts"
import type { LoginState } from "../shared/model.ts"

const url = "https://account.bilibili.com/h5/account-h5/auth/scan-web"

test("优酷登录后优先读取已登录头像，不等待图片下载或再次点击登录", () => {
  const avatar = { title: "用户", src: "https://static.youku.com/avatar.png", complete: false, naturalWidth: 0 }
  const page = {
    querySelector(selector: string) {
      return selector === ".crmusercenter_avatar_logined"
        ? { querySelector: () => avatar }
        : { innerText: "登录", click: () => assert.fail("不应重复打开登录") }
    },
  } as unknown as Document
  assert.deepEqual(readYoukuProfile(page, true), { name: avatar.title, avatar: avatar.src })
})

test("优酷区分未登录和头像加载中，查询账号不会打开扫码框", () => {
  let clicks = 0
  const button = { innerText: "登录", click: () => clicks++ }
  const page = {
    querySelector: (selector: string) => selector === ".crmusercenter_avatar" ? button : null,
  } as unknown as Document
  assert.equal(readYoukuProfile(page), null)
  assert.equal(clicks, 0)
  assert.equal(readYoukuProfile(page, true), null)
  assert.equal(clicks, 1)
  const pending = { querySelector: () => ({ querySelector: () => null }) } as unknown as Document
  assert.equal(readYoukuProfile(pending, true), undefined)
})

test("扫码框消失时等待头像，只有明确的验证提示才打开优酷页面", () => {
  assert.equal(youkuLoginStep(undefined, "优酷", 6500), "poll")
  assert.equal(youkuLoginStep(undefined, "优酷", 20000), "error")
  assert.equal(youkuLoginStep(undefined, "请验证后继续", 0), "verification")
  assert.equal(youkuLoginStep("verification", "优酷", 0), "verification")
  assert.equal(youkuLoginStep("expired", "优酷", 0), "expired")
})

for (const scenario of [
  { name: "扫码确认", codes: [86101, 86090, 0], expected: ["waiting", "scanned", "success"] },
  { name: "过期", codes: [86038], expected: ["waiting", "expired"] },
  { name: "服务异常", codes: [-1], expected: ["waiting", "error"] },
]) {
  test("二维码登录：" + scenario.name, async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] })
    const states: LoginState[] = []
    const codes = [...scenario.codes]
    const session = {
      async fetch(input: RequestInfo | URL, options?: RequestInit) {
        assert.equal(options?.credentials, "include")
        const data = String(input).endsWith("/generate")
          ? { url, qrcode_key: "test" }
          : { code: codes.shift() }
        return Response.json({ code: 0, data })
      },
    }
    const done = login(session, new AbortController().signal, (state) => states.push(state))
    for (const _ of scenario.codes) {
      await setImmediate()
      t.mock.timers.tick(2000)
    }
    await done
    assert.deepEqual(states[0], { status: "waiting", url })
    assert.deepEqual(
      states.map((state) => state.status),
      scenario.expected,
    )
    assert.equal(codes.length, 0)
  })
}

test("关闭登录框会停止轮询，不再更新界面", async () => {
  const controller = new AbortController()
  const states: LoginState[] = []
  const session = {
    fetch: async () => Response.json({ code: 0, data: { url, qrcode_key: "test" } }),
  }
  const done = login(session, controller.signal, (state) => states.push(state))
  await setImmediate()
  controller.abort()
  await done
  assert.deepEqual(states, [{ status: "waiting", url }])
})
