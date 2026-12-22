type Part = {
  page?: number
  part?: string
  duration?: number
  first_frame?: string
}

type Entry = {
  bvid?: string
  title?: string
  arc?: { pic?: string; duration?: number }
  page?: Part
  pages?: Part[]
}

export type VideoData = {
  title: string
  pic: string
  desc: string
  bvid: string
  pages?: Part[]
  ugc_season?: { title: string; cover: string; sections: { episodes: Entry[] }[] }
}

// Runs in the video page alongside inspectPage. Keep it independent of module scope.
export function videoEpisodes(video: VideoData | undefined, image: (src?: string) => string) {
  if (!video) return []
  const items = []
  const entries = (video.ugc_season?.sections || [])
    .flatMap((section) => section.episodes || [])
    .filter((entry) => entry.bvid)
  if (!entries.length && video.bvid && video.pages?.length) {
    entries.push({ bvid: video.bvid, pages: video.pages })
  }

  for (const entry of entries) {
    let parts = entry.pages || []
    // Some collections only include a summary for the current video.
    if (entry.bvid === video.bvid && video.pages && video.pages.length > parts.length) {
      parts = video.pages
    }
    if (!parts.length) parts = [entry.page || {}]
    for (const [index, part] of parts.entries()) {
      const page = part.page || index + 1
      let name = entry.title || part.part
      if (parts.length > 1) {
        name = part.part || "P" + page
        if (entry.title && !name.includes(entry.title)) name = entry.title + " · " + name
      }
      items.push({
        name,
        url: "https://www.bilibili.com/video/" + entry.bvid + "/?p=" + page,
        cover: image(part.first_frame || entry.arc?.pic),
        duration: part.duration ?? (parts.length === 1 ? entry.arc?.duration : 0),
      })
    }
  }
  return items
}
