// Orthographic projection of a gridded cube inside an instrument dial.
const corners = [
  [0, -59],
  [52, -29],
  [52, 30],
  [0, 60],
  [-52, 30],
  [-52, -29],
];
export function Hologram() {
  return (
    <svg
      className="hologram"
      aria-hidden="true"
      viewBox="-170 -160 340 320"
      fill="none"
    >
      <defs>
        <radialGradient id="halo">
          <stop stopColor="#0debd1" stopOpacity=".4" />
          <stop offset=".43" stopColor="#09c8cb" stopOpacity=".14" />
          <stop offset="1" stopColor="#007a8f" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="face" x1="0" y1="0" x2=".8" y2="1">
          <stop stopColor="#03b99f" stopOpacity=".48" />
          <stop offset="1" stopColor="#00aaee" stopOpacity=".04" />
        </linearGradient>
        <linearGradient id="beam">
          <stop stopColor="#00d9de" stopOpacity="0" />
          <stop offset=".5" stopColor="white" />
          <stop offset="1" stopColor="#00d9de" stopOpacity="0" />
        </linearGradient>
        <filter id="fuzz" x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur stdDeviation="3" />
        </filter>
      </defs>
      <circle r="160" fill="url(#halo)" />
      <g stroke="currentColor">
        <circle r="102" opacity=".22" />
        <circle r="92" strokeDasharray="1 5" opacity=".5" />
        <circle r="144" strokeDasharray="3 7" opacity=".25" />
        <circle r="134" opacity=".14" />
        <path d="M-167 0h61m212 0h61M0 -155v47M0 108v47" opacity=".3" />
        <g className="orbit">
          <circle r="134" strokeWidth="2" strokeDasharray="52 8 6 8 6 341" />
          <circle
            r="104"
            strokeWidth="3"
            strokeDasharray="72 255"
            strokeDashoffset="-72"
          />
        </g>
        {Array.from({ length: 120 }, (_, i) => (
          <path
            key={i}
            d={"M0 -125v" + (i % 10 === 0 ? 13 : i % 5 === 0 ? 9 : 4)}
            opacity={i % 10 === 0 ? 0.85 : 0.35}
            transform={`rotate(${i * 3})`}
          />
        ))}
        {[0, 90, 180, 270].map((angle) => (
          <g key={angle} transform={`rotate(${angle})`}>
            <path d="M-72 -52v-20h20" strokeWidth="2.5" />
            <path
              d="M-5 -148L0 -141 5 -148Z"
              fill="currentColor"
              stroke="none"
            />
          </g>
        ))}
      </g>
      <g className="holo-cube" stroke="#76fff0" strokeLinejoin="round">
        <path d="M-52 -29L0 -59 52 -29 0 1Z" fill="#13fff1" fillOpacity=".27" />
        <path d="M-52 -29L0 1V60L-52 30Z" fill="url(#face)" />
        <path d="M52 -29L0 1V60L52 30Z" fill="#0798b7" fillOpacity=".15" />
        <path
          d="M-52 30L0 0 52 30M0 0V-59"
          strokeDasharray="3 4"
          opacity=".5"
        />
        {[-1, 1].map((side) => (
          <g
            key={side}
            transform={`scale(${side},1)`}
            strokeWidth=".65"
            opacity=".58"
          >
            {[1, 2, 3].map((i) => (
              <path
                key={i}
                d={`M${13 * i} ${1 - 7.5 * i}v59 M0 ${1 + 14.75 * i}l52 -30 M${-13 * i} ${1 - 7.5 * i}l52 -30`}
              />
            ))}
          </g>
        ))}
        {corners.map(([x, y]) => (
          <circle key={x + "-" + y} cx={x} cy={y} r={2.2} fill="white" />
        ))}
        <g className="beam" stroke="url(#beam)">
          <path d="M-92 0H92" strokeWidth="10" filter="url(#fuzz)" />
          <path d="M-92 0H92" strokeWidth="1.6" />
        </g>
      </g>
    </svg>
  );
}

export function Sights({ sweep }: { sweep: boolean }) {
  return (
    <div className="sights" aria-hidden="true">
      <div className="ruler" />
      <div className="rail left" />
      <div className="rail right" />
      <div className="frame-ticks">
        <i />
        <i />
        <i />
        <i />
      </div>
      <div className="crosshair" />
      {sweep && <div className="scan-sweep" />}
    </div>
  );
}
