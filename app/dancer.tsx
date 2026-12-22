import "./dancer.css"

// Mirror the limbs in local coordinates so the same steps work on either side.
function Leg() {
  return (
    <g className="step">
      <path d="M-11 0q-15 9-9 29" fill="none" stroke="#7972ff" strokeWidth="19" />
      <g transform="translate(-22 28)">
        <path fill="#fc477f" d="M10-4H-8l-12 5q-9 4-3 12H9Z" />
        <path d="M-23 12H9M-10-2l2 5" stroke="white" strokeWidth="5" />
      </g>
    </g>
  )
}

function Arm() {
  return (
    <g className="wave">
      <path d="M0 0Q-13 13-32 8" stroke="#ff9e28" strokeWidth="19" fill="none" />
      <g transform="translate(-32 8)">
        <g className="elbow">
          <path d="M0 0L-10-17" stroke="#ffcd3a" strokeWidth="19" />
          <path d="M-14-11l11-6" stroke="#ff7853" strokeWidth="7" />
          <circle cx="-14" cy="-24" r="10" fill="#ffbd8a" />
          <path d="M-9-21l5-8" stroke="#ffbd8a" strokeWidth="8" />
        </g>
      </g>
    </g>
  )
}

export default function Dancer() {
  return (
    <svg
      className="dancer"
      viewBox="-150 -160 300 240"
      role="status"
      aria-label="正在加载视频"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <ellipse className="shadow" cy="52" rx="52" ry="7" fill="#030925" opacity=".65" />
      <g className="beats">
        <path fill="#5cead8" d="M-110-84v26a8 7 0 1 1-5-6v-25l20-5v10Z" />
        <path fill="#ffc849" d="M94-64v24a8 7 0 1 1-5-6v-25l26-6v29a8 7 0 1 1-5-6v-14Z" />
        <path fill="#ff72ae" d="M-105 6q2 12 12 13-10 2-12 13-2-11-12-13 10-2 12-13Z" />
        <path fill="#a18bff" d="M62-123q2 12 12 13-10 2-12 13-2-11-12-13 10-2 12-13Z" />
      </g>
      <g className="bounce">
        <Leg />
        <g transform="scale(-1 1)">
          <Leg />
        </g>
        <g className="groove">
          <g transform="translate(-17 -27)">
            <Arm />
          </g>
          <g transform="translate(17 -27) scale(-1 1)">
            <Arm />
          </g>
          <path fill="#ffcb36" d="M-18-35Q-24-30-27-2Q-30 12 0 11T27-2Q23-34 16-35Z" />
          <path d="M-20 3Q0 8 20 3" fill="none" stroke="#ff9621" strokeWidth="7" />
          <path d="M-4-23l-5 12h7l-2 9L9-16H2l4-7Z" fill="#ff526b" />
          <g transform="translate(0 -61)">
            <g className="nod">
              <path d="M-40-6C-40-60 40-60 40-6" stroke="#43e2dc" strokeWidth="9" fill="none" />
              <rect x="-42" y="-37" width="84" height="68" rx="33" fill="#342463" />
              <rect x="-35" y="-22" width="70" height="57" rx="27" fill="#ffc393" />
              <path fill="#342463" d="M-38 2Q-42-41 0-34T38 0Q24-4 19-18Q9-4-6-5L0-15Q-12-1-38 2" />
              <path d="M-20 9q5-8 10 0m20 0q5-8 10 0" fill="none" stroke="#39214b" strokeWidth="4" />
              <path d="M-8 15Q0 17 8 15C7 30-7 30-8 15" fill="#762145" />
              <path d="M-25 16h5m40 0h5" stroke="#ff857e" strokeWidth="6" />
              <path d="M-40-5v16M40-5v16" stroke="#36cbcb" strokeWidth="17" />
              <path d="M-45-4v11M45-4v11" stroke="#84fff0" strokeWidth="6" />
              <path d="M-26-22q6-7 17-8" fill="none" stroke="#6550a8" strokeWidth="6" />
            </g>
          </g>
        </g>
      </g>
    </svg>
  )
}
