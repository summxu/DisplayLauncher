import assert from "node:assert/strict"
import test from "node:test"
import { setImmediate } from "node:timers/promises"
import { login } from "../electron/login.ts"
import type { LoginState } from "../shared/model.ts"

const url = "https://account.bilibili.com/h5/account-h5/auth/scan-web"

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
