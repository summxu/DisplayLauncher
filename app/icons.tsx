const shapes = {
  tv: (
    <>
      <rect x="2" y="4" width="20" height="16" rx="5" fill="currentColor" stroke="none" />
      <path d="m10 8 6 4-6 4z" fill="var(--cut,#0c2449)" stroke="none" />
    </>
  ),
  game: (
    <>
      <path
        fill="currentColor"
        stroke="none"
        d="M5 4c2-1 4 1 7 1s5-2 7-1c3 1 5 12 4 14-2 4-6-2-7-2H8c-1 0-5 6-7 2C0 16 2 5 5 4Z"
      />
      <g stroke="var(--cut,#0c2449)" strokeWidth="1.8">
        <path d="M5 10h4m-2-2v4m9-1h.1M18 9h.1" />
      </g>
    </>
  ),
  photo: (
    <>
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <circle cx="8" cy="9" r="1.4" />
      <path d="m3 17 5-5 3 3 4-5 6 7" />
    </>
  ),
  camera: (
    <>
      <rect x="2" y="5" width="14" height="14" rx="3" />
      <path d="m16 10 6-4v12l-6-4Z" />
    </>
  ),
  history: (
    <>
      <path d="M3 11a9 9 0 1 1 2 7M1 9l2 3 3-2m6-3v5l4 2" />
    </>
  ),
  star: (
    <>
      <circle cx="12" cy="12" r="10" fill="currentColor" stroke="none" />
      <path
        fill="#0b2041"
        stroke="none"
        d="m12 4 2.3 5 5.7.6-4.2 4 1.1 5.5-4.9-2.8-4.9 2.8 1.1-5.5-4.2-4L9.7 9Z"
      />
    </>
  ),
  exit: <path d="M14 5V3H4v18h10v-2m-4-7h11m-4-4 4 4-4 4" />,
  play: <path fill="currentColor" stroke="none" d="M5 4q0-2 2-1l13 8q2 1 0 2L7 21q-2 1-2-1Z" />,
  next: <path d="m9 5 7 7-7 7" />,
  grid: <path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z" />,
  back: <path d="m11 5-7 7 7 7m-7-7h16" />,
  settings: (
    <>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="3" />
      <path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2" />
    </>
  ),
}
export type SymbolName = keyof typeof shapes
export function Icon({ name }: { name: SymbolName }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {shapes[name]}
    </svg>
  )
}
