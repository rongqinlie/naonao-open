// 两个画面沿用同一条地平线，花纹不承载模型信息。
export function modelArt(video: boolean, id: string) {
  const sky = video ? ["#35499e", "#8875de", "#e9a9d1"] : ["#8197f4", "#f3afcb", "#ffd897"];
  return <svg className="naonaoArt" viewBox="0 0 300 96" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id={id + "sky"} x1="0" y1="0" x2="0.16" y2="0.85">
        <stop stopColor={sky[0]} />
        <stop offset=".62" stopColor={sky[1]} />
        <stop offset="1" stopColor={sky[2]} />
      </linearGradient>
      <radialGradient id={id + "glow"}>
        <stop stopColor="#fff0bd" stopOpacity=".85" />
        <stop offset="1" stopColor="#fff0bd" stopOpacity="0" />
      </radialGradient>
      <linearGradient id={id + "lake"} x1="0" x2="0" y1="0" y2="1">
        <stop stopColor={video ? "#f4bace" : "#ffe0bb"} />
        <stop offset="1" stopColor={video ? "#7377ce" : "#b199e6"} />
      </linearGradient>
    </defs>
    <rect width="300" height="96" fill={`url(#${id}sky)`} />
    <circle cx="213" cy="48" r="52" fill={`url(#${id}glow)`} opacity={video ? ".4" : ".95"} />
    {video ? <>
      <path d="M217 21a15 15 0 1 0 14 22 17 17 0 0 1-14-22Z" fill="#fff9ef" />
      <path d="m165 34 33-15m40 7 23-9M125 49l29-13" stroke="#fff" strokeWidth=".7" opacity=".6" />
      <path d="M184 13h1m-21 8h1m77 21h1m28-13h1M131 12h1m51 31h1m102-30h1" strokeWidth="1.4" strokeLinecap="round" stroke="#fff" />
    </> : <>
      <circle cx="213" cy="51" r="16" fill="#fff6d9" />
      <path d="M128 37q5-1 8 3 0-4 6-6m13-8q4-1 6 2 1-3 5-4m-22 27q3 0 4 2 1-3 5-4" fill="none" stroke="#625182" strokeWidth="1.3" strokeLinecap="round" />
    </>}
    <path d="M-5 61 59 36 87 48 99 44 141 61 177 48 199 58 221 54 243 61 300 31V83H0" fill={video ? "#7972c5" : "#c887ae"} opacity=".68" />
    <path d="m0 28 41 23 32 5 41 14 33-9 50 11 43-15 27-6 33-14v39H0" fill={video ? "#5656a4" : "#8e75b5"} />
    <path d="M0 70h300v26H0Z" fill={`url(#${id}lake)`} />
    <path d="M176 72h49m-28 3h31m-40 3h25m-6 4h28m-61 1h21m9 4h13m-82-11h27m-54 13h50" fill="none" stroke="#ffe7d4" opacity=".85" />
    <path d="M0 43 18 48 30 46 52 59 81 65 99 73 133 79 69 82 31 96H0Zm300 7-21 11-8 1-31 12 60 4Z" fill={video ? "#3c4285" : "#695c99"} />
    <path d="M0 68 Q45 75 68 86L109 96H0Zm300-5-21 3-20 11-35 7-21 12h97Z" fill={video ? "#262e65" : "#494778"} />
  </svg>;
}
