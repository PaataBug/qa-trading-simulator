export function TestSheet() {
  return (
    <svg
      width="22"
      height="24"
      viewBox="0 0 22 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M13 2H3.5v20h15V7L13 2Zm0 0v5h5.5" />
      <path d="m6.5 12.8 2.6 2.6 5.8-5.8M7 18.5h8" />
    </svg>
  )
}

export function Skyline() {
  return (
    <svg
      className="city"
      viewBox="0 0 260 142"
      aria-label="Ink sketch of Tbilisi"
      role="img"
    >
      <circle cx="189" cy="51" r="34" fill="#f6cb60" />
      <g
        fill="none"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <path
          d="M5 89Q44 47 75 67T142 74Q186 50 253 89M7 95Q44 63 62 74T112 89M146 83Q187 59 225 78T256 88"
          opacity=".6"
        />
        <g strokeWidth="1.6">
          <path d="M74 70l9-52 6 55M78 46h9m-8-5h7m-10 13h12M82 16l1-11m-3 20h6M6 113l16-8 14 2 17-9 11 2 14-13 19 3 9-7 8 1 14-9 26 7 13-2 10 4 21-4 49 21" />
          <path
            fill="#f8f6ee"
            d="M103 122V90l13-13 12 13v32zm7-39V66l6-17 6 17v18m-12-17h12m-6-18V39m-3 5h6m-7 31v-4m7 4v-4"
          />
          <path
            fill="#f8f6ee"
            d="M28 124v-16l14-8 15 6v18zm32-1V98l12-7 17 5v28zm73 0V97l22-11 16 12v25zm43 1v-18l12-10 14 10v18zm31 0V99l11-8 17 8v24"
          />
          <path d="M33 111h20m10-10h23m-20 5v6m7-6v6m8-6v6m54-12h34m-27 4v7m8-7v7m9-7v7m23 2h14m15-12h21M11 124q122-4 238 0M42 130l97-2m12 0 69 2M77 134h103" />
        </g>
      </g>
    </svg>
  )
}

export function Sun() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="19"
      height="19"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="5" />
      <path d="M12 0v4M12 20v4M0 12h4m16 0h4M3 3l3 3m12 12 3 3M3 21l3-3M18 6l3-3" />
    </svg>
  )
}
