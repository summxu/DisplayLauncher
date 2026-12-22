import { createElement as h, useEffect, useState } from "react"

const { pathname } = location
const screen = pathname === "/"
const { default: Page } = await (screen ? import("./home.js") : import("./admin.js"))
const initial = JSON.parse(document.getElementById("catalog").textContent)

function App() {
  const [catalog, setCatalog] = useState(initial)
  useEffect(() => {
    const events = new EventSource("/events")
    let request = 0
    async function refresh() {
      const index = ++request
      const response = await fetch(screen ? "/api/screen" : "/api/catalog").catch(() => null)
      if (!response?.ok) return
      const next = await response.json()
      if (index === request) setCatalog(next)
    }
    events.onopen = events.onmessage = refresh
    return () => {
      request++
      events.close()
    }
  }, [])
  return h(Page, { catalog, pathname })
}

ReactDOM.hydrateRoot(document.getElementById("root"), h(App))
