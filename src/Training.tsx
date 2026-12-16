import { useState, useRef } from 'react'

const courses = [
  [
    'Claude Code in Action',
    'Anthropic',
    'I start with the failing assertion and trace it back to the browser action that triggered it. Then I check the assistant’s explanation against the records.',
    'Inspect the test',
    'test',
    'https://verify.skilljar.com/c/89ajkb2afpsz',
  ],
  [
    'Model Context Protocol: Advanced Topics',
    'Anthropic',
    'I match the instruction and account before comparing orders. If the order history is missing, I can confirm the timeout but I can’t tell whether the order was accepted.',
    'Check the missing history',
    'ai/B/1',
    'https://verify.skilljar.com/c/iqpvqzdkkh86',
  ],
  [
    'Introduction to Agent Skills',
    'Anthropic',
    'I’d turn the repeatable parts of a failure investigation into a skill. I’d keep the release decision with the reviewer.',
    'See the release decision',
    'release',
    'https://verify.skilljar.com/c/p57rbhdwu4qa',
  ],
  [
    'Claude Code 101',
    'Anthropic',
    'A useful first task is to explain what a test expects. In this example, the assertion counts accepted order IDs for one instruction.',
    'Read the assertion',
    'test',
    'https://verify.skilljar.com/c/3dnjgj4qqtpw',
  ],
  [
    'Introduction to Model Context Protocol',
    'Anthropic',
    'The five read-only tools expose the browser events, instruction, orders, fills and assertion. When a record is unavailable, the investigation needs to say so.',
    'Explore the missing records',
    'ai/B/1',
    'https://verify.skilljar.com/c/hesrbvmhtmjh',
  ],
  [
    'Introduction to Subagents',
    'Anthropic',
    'I’d ask one agent to reconstruct the browser timeline and another to check the ledger. Before combining their findings, I’d verify that both used the same run.',
    'Compare the records',
    'compare',
    'https://verify.skilljar.com/c/wf7z9axemxm7',
  ],
  [
    'Building with the Claude API',
    'Anthropic',
    'I’d check the structure of a response and then verify the meaning of each claim. A valid citation can still support the wrong conclusion.',
    'Check the retry IDs',
    'ai/A/4',
    'https://verify.skilljar.com/c/4m9a25bgbjf7',
  ],
  [
    'Claude 101',
    'Anthropic',
    'I check where an assistant stops drawing conclusions. In the timeout exercise, acceptance remains unknown until the order history is available.',
    'Read the investigation note',
    'ai/B/1',
    'https://verify.skilljar.com/c/hfafykh9gjdx',
  ],
  [
    'Fundamentals of Testing with TestRail',
    'TestRail',
    'I’d keep the expected result, actual result and evidence together. A deliberate defect and an inconclusive timing observation belong in separate categories.',
    'Explore test history',
    'history',
    'https://www.linkedin.com/in/paata-bugianishvili/overlay/Certifications/1563322058/treasury/',
  ],
] as const
const featuredCount = 6
function Illustration({ n }: { n: number }) {
  const many = (
    count: number,
    draw: (j: number, t: number) => React.ReactNode,
  ) => Array.from({ length: count }, (_, j) => draw(j, j / (count - 1)))
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 360 140"
      className={'plate art' + n}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.15"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M14 18h8m-4-4v8M338 122h8m-4-4v8" opacity=".58" />
      <g transform="translate(180 70)">
        {n === 0 && (
          <g transform="rotate(-14)">
            {many(29, (j, t) => (
              <rect
                key={j}
                x={-80 + 91 * t}
                y="-34"
                width="70"
                height="68"
                rx="5"
                transform={
                  'rotate(' + (-20 + 60 * t) + ' ' + (-45 + 91 * t) + ' 0)'
                }
              />
            ))}
          </g>
        )}
        {n === 1 && (
          <g transform="rotate(-18)">
            {many(34, (j, t) => (
              <ellipse
                key={j}
                cx={-60 + 120 * t}
                cy={+(18 * Math.sin(t * 6.28)).toFixed(3)}
                rx={+(18 + 10 * Math.cos(t * 6.28)).toFixed(3)}
                ry={+(38 - 11 * Math.sin(t * 3.14)).toFixed(3)}
                transform={
                  'rotate(' +
                  Math.round(-20 + 40 * t) +
                  ' ' +
                  (-60 + 120 * t) +
                  ' 0)'
                }
              />
            ))}
          </g>
        )}
        {n === 2 &&
          many(3, (j) => (
            <g key={j} transform={'rotate(' + j * 120 + ')'}>
              {many(13, (k, t) => (
                <ellipse
                  key={k}
                  cx="0"
                  cy="-28"
                  rx={14 + t * 18}
                  ry={31 - t * 4}
                  transform={'rotate(' + (t * 36 - 18) + ')'}
                />
              ))}
            </g>
          ))}
        {n === 3 && (
          <g transform="rotate(19)">
            {many(17, (j, t) => (
              <path
                key={j}
                transform={'translate(0 ' + (-27 + 54 * t) + ')'}
                d="M-79 0 0-30 79 0 0 30Z"
              />
            ))}
          </g>
        )}
        {n === 4 && (
          <g transform="rotate(-22)">
            {many(2, (j) => (
              <g key={j} transform={'translate(' + (j ? 34 : -34) + ' 0)'}>
                {many(15, (k, t) => (
                  <ellipse
                    key={k}
                    rx={25 + t * 26}
                    ry={39 - t * 12}
                    transform={'rotate(' + (55 * t - 27) + ')'}
                  />
                ))}
              </g>
            ))}
          </g>
        )}
        {n === 5 && (
          <g transform="rotate(-9)">
            {many(5, (j) => (
              <g key={j} transform={'rotate(' + j * 72 + ')'}>
                {many(8, (k, t) => (
                  <rect
                    key={k}
                    x={-9 - t * 8}
                    y={-56 + 11 * t}
                    width={18 + t * 16}
                    height="36"
                    transform={'rotate(' + t * 25 + ')'}
                  />
                ))}
              </g>
            ))}
          </g>
        )}
        {n === 6 &&
          many(25, (j, t) => (
            <ellipse
              key={j}
              cx={t * 90 - 45}
              cy="0"
              rx="22"
              ry="49"
              transform={'rotate(' + (t * 90 - 45) + ')'}
            />
          ))}
        {n === 7 &&
          many(30, (j, t) => (
            <ellipse
              key={j}
              rx="59"
              ry="19"
              transform={'rotate(' + t * 175 + ')'}
            />
          ))}
        {n === 8 &&
          many(18, (j, t) => (
            <path
              key={j}
              transform={'translate(' + (-35 + t * 70) + ' 0)'}
              d="M-45 4 -17 38 44 -37"
            />
          ))}
      </g>
    </svg>
  )
}
function issuer(i: number) {
  return courses[i][1]
}
function date(i: number) {
  return issuer(i) === 'TestRail' ? 'Oct 2023' : 'May 2026'
}
export function Training() {
  const [expanded, setExpanded] = useState(false)
  const [selected, pick] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  const launcher = useRef<HTMLButtonElement | null>(null)
  const [title, , note, label, link, credential] = courses[selected]
  return (
    <section id="training" aria-labelledby="cert-title">
      <div className="sh">
        <h2 id="cert-title">
          Selected <i>certificates</i>
        </h2>
        <span className="subtle">Engineering &amp; QA</span>
      </div>
      <div id="certs">
        {courses
          .slice(0, expanded ? courses.length : featuredCount)
          .map(([name], i) => (
            <button
              type="button"
              className="cert"
              key={name}
              aria-haspopup="dialog"
              onClick={(e) => {
                launcher.current = e.currentTarget
                pick(i)
                requestAnimationFrame(() => dialog.current?.showModal())
              }}
            >
              <Illustration n={i} />
              <span className="certText">
                <b>{name}</b>
                <span className="issuer">
                  {issuer(i)}　·　{date(i)}
                </span>
                <span className="openCert" aria-hidden="true">
                  ↗
                </span>
              </span>
            </button>
          ))}
      </div>
      <div className="footrow">
        <button
          type="button"
          className="more"
          aria-controls="certs"
          aria-expanded={expanded}
          onClick={(e) => {
            const trigger = e.currentTarget
            setExpanded(!expanded)
            if (expanded)
              requestAnimationFrame(() =>
                trigger.scrollIntoView({ block: 'nearest' }),
              )
          }}
        >
          {expanded
            ? 'Show selected only −'
            : 'Show ' +
              (courses.length - featuredCount) +
              ' more certificates ＋'}
        </button>
      </div>
      <dialog
        ref={dialog}
        className="courseDialog"
        aria-labelledby="courseTitle"
        onClose={(event) => {
          // A queued close event must not steal focus from the next card.
          if (event.currentTarget.open) return
          if (document.activeElement === document.body)
            launcher.current?.focus({ preventScroll: true })
          launcher.current = null
        }}
      >
        <Illustration n={selected} />
        <button
          type="button"
          className="dismiss"
          aria-label="Close certificate details"
          onClick={() => dialog.current?.close()}
        >
          ×
        </button>
        <div className="detailBody">
          <span className="issuer">
            {issuer(selected)}　·　{date(selected)}
          </span>
          <h3 id="courseTitle">{title}</h3>
          <a className="verifyCourse" href={credential} target="_blank" rel="noopener noreferrer">
            {issuer(selected) === 'TestRail' ? 'View certificate on LinkedIn' : 'Verify on Skilljar'} ↗
          </a>
          <h4>How I approach QA</h4>
          <p>{note}</p>
          <a
            href={'#' + link}
            onClick={() => {
              launcher.current = null
              dialog.current?.close()
            }}
          >
            {label} →
          </a>
        </div>
      </dialog>
    </section>
  )
}
