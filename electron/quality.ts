export type Quality = {
  label: string
  selected: boolean
  restricted: boolean
}

// Keep the player's order for equivalent variants, including HDR and codec choices.
function resolution(label: string) {
  const match = label.match(/(\d{3,4})\s*p/i)
  if (match) return Number(match[1])
  if (/8K/i.test(label)) return 4320
  if (/4K/i.test(label)) return 2160
  if (/2K/i.test(label)) return 1440
  if (/原画/.test(label)) return 4320
  if (/蓝光|杜比|HDR/i.test(label)) return 1080
  if (/超清/.test(label)) return 720
  if (/高清/.test(label)) return 480
  if (/流畅|标清/.test(label)) return 360
  return 0
}

export function bestQuality<T extends Quality>(choices: T[], rejected: Set<string>) {
  let best: T | undefined
  let highest = 0
  for (const choice of choices) {
    const { label } = choice
    if (choice.restricted || rejected.has(label) || /自动|登录|购买|付费|试看|增强/.test(label)) continue
    const size = resolution(label)
    const score = size && size * 10 + Number(/原画|高帧率|60\s*(?:帧|fps)|高码率|\+/i.test(label))
    if (score > highest) {
      best = choice
      highest = score
    }
  }
  return best
}
