import { hasEvidence } from './Investigation'
import { Leadership, supported } from './Leadership'
import { useState } from 'react'
import { TestSheet } from './Artwork'

const events = [
  {
    label: 'Submit a buy order for 100 units',
    time: '01',
    check:
      'I capture the first request and its client reference, A17, so I can trace the order across both attempts.',
  },
  {
    label: 'Let the browser time out',
    time: '02',
    check:
      'I delay the response and check that the screen shows the order as unconfirmed. A timeout alone can’t tell me if the order failed.',
  },
  {
    label: 'Retry the same order',
    time: '03',
    check:
      'I compare both requests. The retry should keep reference A17, the same instrument and the original quantity of 100 units.',
  },
  {
    label: 'See one confirmation',
    time: '04',
    check:
      'The screen shows one confirmation for 100 units. I’d check the server’s order history for a second order under A17.',
  },
]

const answers = [
  [
    'One order',
    'Possibly. The first order could have gone through before its confirmation was lost. The retry might have created another.',
  ],
  [
    'Two orders',
    'Possibly. The retry could also have returned the original order ID. Two requests alone don’t prove that two orders were accepted.',
  ],
  [
    'Need more evidence',
    'Exactly. I’d look up A17 in the order history and count distinct server order IDs. Then I’d check both the executions and any orders still open.',
  ],
]

export function CaseStudy() {
  const [step, setStep] = useState(0)
  const [answer, setAnswer] = useState<number | null>(null)
  const last = step === events.length - 1

  function selectStep(index: number) {
    setStep(index)
    setAnswer(null)
  }

  return (
    <article
      className="study"
      id="order"
      tabIndex={-1}
      aria-labelledby="case-title"
    >
      <div className="brief">
        <div className="case-label">
          <TestSheet />
          <b>QA case study</b>
          <span>Simulated trade</span>
        </div>
        <h2 id="case-title">
          Testing for <br />
          <i>duplicate orders</i>
        </h2>
        <p>
          I simulated a lost reply after a trader clicked Buy. Could a retry
          turn 100 units into 200?
        </p>
        <div className="expected">
          <h3>Expected result</h3>
          <p>One order for 100 units, even after a retry.</p>
        </div>
        <div className="case-links">
          <a href="#tools">How I test ↓</a>
          <a href="#release">Would I ship it? ↓</a>
        </div>
      </div>

      <section id="story" className="replay" aria-labelledby="steps-title">
        <div className="lineup">
          <h3 id="steps-title">Test steps</h3>
          <button
            className="next"
            onClick={() => selectStep(last ? 0 : step + 1)}
          >
            {last ? 'Start again' : 'Next step'}{' '}
            <span aria-hidden="true">{last ? '↺' : '→'}</span>
          </button>
        </div>
        <div className="rsteps" role="group" aria-label="Test steps">
          {events.map(({ label, time }, index) => (
            <button
              key={time}
              aria-pressed={index === step}
              onClick={() => selectStep(index)}
            >
              <span className="marker" aria-hidden="true" />
              <span>{label}</span>
              <span className="ordinal" aria-hidden="true">
                {time}
              </span>
            </button>
          ))}
        </div>
        <div className="stage" aria-live="polite" aria-atomic="true">
          <h3>
            What I check{' '}
            <span>
              Step {step + 1} of {events.length}
            </span>
          </h3>
          <p>{events[step].check}</p>
        </div>
        {!last && (
          <a className="jump" href="#follow">
            Follow the recorded retry ↓
          </a>
        )}
      </section>
      {last && (
        <fieldset className="question">
          <legend>How many orders did the platform accept?</legend>
          <div className="choices">
            {answers.map(([label], i) => (
              <button
                key={label}
                aria-pressed={answer === i}
                onClick={() => setAnswer(i)}
              >
                {label}
              </button>
            ))}
          </div>
          <p role="status">{answer !== null && answers[answer][1]}</p>
          {answer !== null && <a href="#follow">Check the evidence →</a>}
        </fieldset>
      )}
    </article>
  )
}

const decisions = [
  [
    'What changed in the corrected version?',
    'One reference can create one order per account and run.',
    'I kept A17 and the order terms unchanged. In run 440a1a64, both requests mapped to O-301. Only the retry returned a confirmation. I saw one fill and zero open. Both corrected browser runs passed.',
  ],
  [
    'What could give me a false positive?',
    'Two fills can belong to one order.',
    'In a separate ledger check I staged fills of 40 and 60 against one order. I count distinct order IDs for each reference, then reconcile the fills and remaining quantity. A second intentional buy with a new reference must still go through.',
  ],
  [
    'What if the instruction changes?',
    'I’d reject the conflicting retry.',
    'The service compares side, instrument, type and quantity after a reference conflict. In separate API checks I changed the quantity and then the side. Each returned HTTP 409. Silently replaying the old order would hide the change.',
  ],
  [
    'How far would I clear the fix?',
    'I’d clear this retry path in the simulator.',
    'I used one simulated service and deterministic fills. Before a wider release I’d repeat the test across service restarts and concurrent instances, then check late executions and reconciliation with a venue.',
  ],
]
export function ReleaseReview() {
  if (!hasEvidence || !supported)
    return (
      <section id="release">
        <h2>Decision pending</h2>
        <p>
          I need consistent timing and order evidence to clear this retry. A
          confirmed duplicate still blocks release.
        </p>
      </section>
    )
  return (
    <>
      <Leadership />
      <section
        className="decision"
        id="replay-review"
        aria-labelledby="decision-title"
      >
        <div>
          <h2 id="decision-title">
            Earlier replay
            <br /> <i>questions</i>
          </h2>
          <p>
            I’d hold both faulty versions. In one, the trader bought 200 units.
            In the other, the position looked right while another 100 units
            could still execute.
          </p>
        </div>
        <div>
          {decisions.map(([label, verdict, body], i) => (
            <details className="reason" key={label} open={i === 0}>
              <summary>{label}</summary>
              <p>
                <b>{verdict}</b> {body}
              </p>
            </details>
          ))}
          <div className="case-links">
            <a href="#compare">Compare the runs ↑</a>
            <a href="#ai">AI investigation ↓</a>
          </div>
        </div>
      </section>
    </>
  )
}
