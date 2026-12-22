export function Mark() {
  return (
    <svg
      aria-hidden="true"
      width="36"
      height="36"
      viewBox="0 0 40 40"
      fill="none"
    >
      <defs>
        <linearGradient id="logo" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#608fff" />
          <stop offset="1" stopColor="#2443f6" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="12" fill="url(#logo)" />
      {Array.from({ length: 6 }, (_, i) => (
        <path
          key={i}
          transform={`rotate(${i * 60} 20 20)`}
          d="M12.1 9.8A13 13 0 0 1 24.7 7.9L20.9 14.5H14.8Z"
          fill="white"
        />
      ))}
    </svg>
  );
}

export function Lens() {
  return (
    <svg
      className="lens"
      aria-hidden="true"
      viewBox="-125 -125 250 250"
      fill="none"
    >
      <defs>
        <radialGradient id="glow">
          <stop stopColor="#4a8dff" stopOpacity=".55" />
          <stop offset="1" stopColor="#346bff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="rim" x1="0" y1="0" x2=".8" y2="1">
          <stop stopColor="#9cf9ff" />
          <stop offset=".31" stopColor="#417cfa" />
          <stop offset=".58" stopColor="#193675" />
          <stop offset="1" stopColor="#9c91ff" />
        </linearGradient>
        <radialGradient id="iris">
          <stop offset=".3" stopColor="#060d2b" />
          <stop offset=".44" stopColor="#0d2872" />
          <stop offset=".56" stopColor="#2467fd" />
          <stop offset=".76" stopColor="#142989" />
          <stop offset=".9" stopColor="#101a44" />
          <stop offset="1" stopColor="#080e27" />
        </radialGradient>
        <linearGradient id="blade" x1="0" y1="0" x2=".7" y2="1">
          <stop stopColor="#75eeff" />
          <stop offset=".65" stopColor="#406aff" stopOpacity=".52" />
          <stop offset="1" stopColor="#4e2eff" stopOpacity=".09" />
        </linearGradient>
        <radialGradient id="glass" cx=".23" cy=".19" r=".9">
          <stop stopColor="#8ae5ff" stopOpacity=".65" />
          <stop offset=".45" stopColor="#4587ff" stopOpacity="0" />
          <stop offset=".73" stopColor="#3932d4" stopOpacity=".08" />
          <stop offset="1" stopColor="#9b62ff" stopOpacity=".66" />
        </radialGradient>
        <filter id="blur">
          <feGaussianBlur stdDeviation="3" />
        </filter>
      </defs>
      <circle r="125" fill="url(#glow)" />
      <circle r="105" stroke="#688ce0" strokeOpacity=".3" strokeWidth=".6" />
      <circle
        r="86"
        stroke="#7399fd"
        strokeOpacity=".38"
        strokeWidth=".8"
        strokeDasharray="2 5"
      />
      {Array.from({ length: 72 }, (_, i) => (
        <path
          key={i}
          transform={`rotate(${i * 5})`}
          stroke="#84aeff"
          opacity={i % 9 === 0 ? 0.85 : 0.35}
          d={i % 9 === 0 ? "M0-110v11" : "M0-105v4"}
        />
      ))}
      <circle r="75" fill="#081329" stroke="url(#rim)" strokeWidth="1.5" />
      <circle r="70" stroke="#1b3364" strokeWidth="6" />
      <circle
        r="70"
        stroke="#678fff"
        strokeWidth="4"
        strokeDasharray=".5 2.3"
        opacity=".8"
      />
      <circle r="66" stroke="url(#rim)" />
      <circle r="60.5" fill="url(#iris)" stroke="#4978e0" />
      {Array.from({ length: 9 }, (_, i) => (
        <path
          key={i}
          transform={`rotate(${i * 40})`}
          d="M-39-45A59 59 0 0 1-1-59 Q-26-41-19-10L-27 4Q-43-13-39-45"
          fill="url(#blade)"
          opacity=".72"
        />
      ))}
      <circle r="38" stroke="#81d4ff" strokeOpacity=".45" />
      <circle r="31" fill="#070e2c" stroke="#699bff" strokeWidth="2" />
      <circle r="25" stroke="#233d7d" />
      <circle r="15" fill="#050819" stroke="#152653" />
      <circle r="60" fill="url(#glass)" />
      <ellipse
        cx="-23"
        cy="-35"
        rx="19"
        ry="6"
        transform="rotate(-35 -23 -35)"
        fill="#b9fdff"
        opacity=".7"
        filter="url(#blur)"
      />
      <ellipse
        cx="22"
        cy="39"
        rx="14"
        ry="4"
        transform="rotate(-32 22 39)"
        fill="#af86ff"
        opacity=".8"
        filter="url(#blur)"
      />
      <circle cx="-11" cy="-13" r="5" fill="#befbff" opacity=".8" />
      <circle cx="-2" cy="-17" r="2" fill="#fff" />
    </svg>
  );
}

export function Empty() {
  return (
    <svg
      aria-hidden="true"
      width="108"
      height="90"
      viewBox="0 0 108 90"
      fill="none"
    >
      <circle cx="54" cy="45" r="43" fill="#f3f6ff" />
      <rect
        x="17"
        y="23"
        width="67"
        height="40"
        rx="8"
        transform="rotate(-10 17 23)"
        fill="#e6ecff"
        stroke="#b3c5ff"
        strokeWidth="1.5"
      />
      <rect
        x="21"
        y="29"
        width="69"
        height="41"
        rx="8"
        fill="white"
        stroke="#8fa9ff"
        strokeWidth="1.7"
      />
      <path
        d="M31 50h5l4-9 5 17 4-8h4"
        stroke="#466cfe"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M60 46h20M60 54h13"
        stroke="#c1d0ff"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M91 13v10m-5-5h10M12 63v7m-3.5-3.5h7"
        stroke="#91acff"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}
