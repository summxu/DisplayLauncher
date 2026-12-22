import test from "node:test"
import assert from "node:assert/strict"
import { bestQuality } from "../electron/quality.ts"

function option(label: string, restricted = false) {
  return { label, restricted, selected: false }
}

test("电视按可用分辨率和帧率选画质，跳过受限和自动档", () => {
  const options = [
    option("自动(4K 超高清)"),
    option("4K 超高清", true),
    option("720P 准高清"),
    option("1080P 高清"),
    option("1080P 高清 60帧"),
  ]
  assert.equal(bestQuality(options, new Set()), options[4])
  options[1].restricted = false
  assert.equal(bestQuality(options, new Set()), options[1])
})

test("直播首选高帧率原画，未成功切换时回退到超清，不点击画质增强", () => {
  const options = [
    option("自动（720P 超清）"),
    option("画质增强"),
    option("720P 超清"),
    option("1080P 原画（高帧率）"),
  ]
  const rejected = new Set<string>()
  assert.equal(bestQuality(options, rejected), options[3])
  rejected.add(options[3].label)
  assert.equal(bestQuality(options, rejected), options[2])
  rejected.add(options[2].label)
  assert.equal(bestQuality(options, rejected), undefined)
})
