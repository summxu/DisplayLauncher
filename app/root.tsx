import {
  Links,
  Meta,
  Outlet,
  Scripts,
  useLoaderData,
  useLocation,
  type LoaderFunctionArgs,
} from "react-router"
import { useEffect, useState, type ReactNode } from "react"
import type { Catalog } from "../shared/model"
import "./base.css"

export function loader({ context, request }: LoaderFunctionArgs) {
  return (context.catalog as (screenOnly: boolean) => Catalog)(new URL(request.url).pathname === "/")
}
export function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <title>DisplayLauncher</title>
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  )
}
export default function App() {
  const initial = useLoaderData<typeof loader>()
  const screenOnly = useLocation().pathname === "/"
  const [catalog, setCatalog] = useState(initial)
  useEffect(() => {
    const events = new EventSource("/events")
    let request = 0
    const refresh = async () => {
      const index = ++request
      const response = await fetch(screenOnly ? "/api/screen" : "/api/catalog").catch(() => null)
      if (!response?.ok) return
      const next = await response.json()
      if (request === index) setCatalog(next)
    }
    events.onmessage = refresh
    events.onopen = refresh
    return () => {
      request++
      events.close()
    }
  }, [screenOnly])
  return <Outlet context={catalog} />
}
