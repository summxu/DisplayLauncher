import { createElement as h, Fragment } from "react"

const shapes = {
  tv: h(
    Fragment,
    null,
    h("rect", { x: "2", y: "4", width: "20", height: "16", rx: "5", fill: "currentColor", stroke: "none" }),
    h("path", { d: "m10 8 6 4-6 4z", fill: "var(--cut,#0c2449)", stroke: "none" }),
  ),
  game: h(
    Fragment,
    null,
    h("path", {
      fill: "currentColor",
      stroke: "none",
      d: "M5 4c2-1 4 1 7 1s5-2 7-1c3 1 5 12 4 14-2 4-6-2-7-2H8c-1 0-5 6-7 2C0 16 2 5 5 4Z",
    }),
    h(
      "g",
      { stroke: "var(--cut,#0c2449)", strokeWidth: "1.8" },
      h("path", { d: "M5 10h4m-2-2v4m9-1h.1M18 9h.1" }),
    ),
  ),
  live: h(
    Fragment,
    null,
    h("circle", { cx: "12", cy: "12", r: "3", fill: "currentColor", stroke: "none" }),
    h("path", {
      d: "M7.5 7.5a6.4 6.4 0 0 0 0 9m9-9a6.4 6.4 0 0 1 0 9M4.6 4.6a10.5 10.5 0 0 0 0 14.8M19.4 4.6a10.5 10.5 0 0 1 0 14.8",
    }),
  ),
  photo: h(
    Fragment,
    null,
    h("rect", { x: "2", y: "4", width: "20", height: "16", rx: "2" }),
    h("circle", { cx: "8", cy: "9", r: "1.4" }),
    h("path", { d: "m3 17 5-5 3 3 4-5 6 7" }),
  ),
  camera: h(
    Fragment,
    null,
    h("rect", { x: "2", y: "5", width: "14", height: "14", rx: "3" }),
    h("path", { d: "m16 10 6-4v12l-6-4Z" }),
  ),
  pause: h("path", { d: "M8 5v14M16 5v14", strokeWidth: "4" }),
  play: h("path", { fill: "currentColor", stroke: "none", d: "M5 4q0-2 2-1l13 8q2 1 0 2L7 21q-2 1-2-1Z" }),
  external: h("path", { d: "M14 3h7v7m0-7L10 14M9 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-4" }),
}

export function Icon({ name }) {
  return h(
    "svg",
    {
      "aria-hidden": "true",
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: "2.3",
      strokeLinecap: "round",
      strokeLinejoin: "round",
    },
    shapes[name],
  )
}
