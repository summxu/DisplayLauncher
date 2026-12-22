import { renderToReadableStream } from "react-dom/server"
import { ServerRouter, type EntryContext } from "react-router"

export default async function render(
  request: Request,
  status: number,
  headers: Headers,
  context: EntryContext,
) {
  const html = await renderToReadableStream(<ServerRouter context={context} url={request.url} />)
  headers.set("Content-Type", "text/html; charset=utf-8")
  return new Response(html, { status, headers })
}
