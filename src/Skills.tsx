import { useState } from 'react'

type Skill = readonly [name: string, x: number, y: number, example: string]
const skills: readonly Skill[] = [
  [
    'TypeScript',
    15,
    12,
    'I’d give the client reference and server order ID different types so a test can’t accidentally compare the wrong identifiers.',
  ],
  [
    'Playwright',
    48,
    24,
    'I’d interrupt the first confirmation, retry in the browser and compare the order references sent by both requests.',
  ],
  [
    'Cypress',
    84,
    11,
    'As an alternative browser test, I’d intercept the response and check that a timeout leaves the order status unknown.',
  ],
  [
    'Postman',
    14,
    47,
    'I’d resend the same order reference and inspect the response. Then I’d try a new reference for a second intentional order.',
  ],
  [
    'REST APIs',
    50,
    54,
    'I’d check whether both requests resolve to the same server order ID, even though the request IDs differ.',
  ],
  [
    'SQL',
    84,
    44,
    'I’d count distinct accepted orders and join their fills. Two fills of 40 and 60 could belong to one order for 100.',
  ],
  [
    'Claude Code',
    15,
    82,
    'I’d use the assistant to draft a failure timeline, then check each claim against the original test evidence.',
  ],
  [
    'MCP',
    48,
    84,
    'I’d give the assistant read-only access to a synthetic test report. Missing order records should leave its conclusion open.',
  ],
  [
    'PostgreSQL',
    84,
    81,
    'I’d compare accepted orders, executions and the final position. An unfilled duplicate can still be open.',
  ],
]

const connections = [
  [0, 1, -9],
  [0, 2, -14],
  [1, 4, 5],
  [2, 4, 8],
  [3, 4, -6],
  [4, 5, -10],
  [5, 8, 6],
  [6, 7, -10],
  [4, 7, -7],
  [7, 8, -7],
] as const

const mapEdges = connections.map(([a, b, bend]) => {
  const [, x, y] = skills[a],
    [, u, v] = skills[b]
  const vertical = Math.abs(u - x) < 10
  const cx = (x + u) / 2 + (vertical ? bend : 0)
  const cy = (y + v) / 2 + (vertical ? 0 : bend)
  return { a, b, d: `M${x} ${y} Q${cx} ${cy} ${u} ${v}` }
})

export function Skills() {
  const [list, setList] = useState(false)
  const [selected, setSelected] = useState(1)
  const [hover, setHover] = useState<number | null>(null)
  const [focus, setFocus] = useState<number | null>(null)
  const current = hover ?? focus ?? selected
  const related = skills.filter((_, i) =>
    mapEdges.some(
      ({ a, b }) => (a === current && i === b) || (b === current && i === a),
    ),
  )

  return (
    <section id="tools" aria-labelledby="tools-title">
      <div className="sh">
        <h2 id="tools-title">How I use my tools</h2>
        <div className="modes" role="group" aria-label="Skills view">
          <button aria-pressed={!list} onClick={() => setList(false)}>
            Map
          </button>
          <button aria-pressed={list} onClick={() => setList(true)}>
            List
          </button>
        </div>
      </div>
      <div className="area">
        <div
          className={list ? 'map list' : 'map'}
          role="group"
          aria-label="Explore related technologies"
        >
          {!list && (
            <svg
              aria-hidden="true"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
            >
              {mapEdges.map(({ a, b, d }) => (
                <path
                  key={d}
                  className={a === current || b === current ? 'on' : ''}
                  d={d}
                />
              ))}
            </svg>
          )}
          {skills.map(([name, x, y], i) => (
            <button
              key={name}
              aria-pressed={i === current}
              className={related.includes(skills[i]) ? 'near' : ''}
              style={list ? undefined : { left: x + '%', top: y + '%' }}
              onPointerEnter={(e) => {
                if (e.pointerType === 'mouse') setHover(i)
              }}
              onPointerLeave={() => setHover(null)}
              onFocus={() => setFocus(i)}
              onBlur={() => setFocus(null)}
              onClick={() => setSelected(i)}
            >
              <i aria-hidden="true" />
              <span>{name}</span>
            </button>
          ))}
        </div>
        <div className="extract" aria-live="polite" aria-atomic="true">
          <span className="subtle">In this example</span>
          <h3>{skills[current][0]}</h3>
          <p>{skills[current][3]}</p>
          <div className="nearby">
            Related · {related.map((s) => s[0]).join(', ')}
          </div>
        </div>
      </div>
    </section>
  )
}
