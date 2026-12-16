import { AIReview } from './AIReview'
import { History } from './History'
import { Investigation } from './Investigation'
import { Skyline, Sun } from './Artwork'
import { CaseStudy, ReleaseReview } from './CaseStudy'
import { Skills } from './Skills'
import { Training } from './Training'
import { Theme } from './Theme'

export function Home() {
  return (
    <>
      <a className="skip" href="#order">
        Skip to case study
      </a>
      <header className="mast" id="top">
        <span className="location">
          <Sun />
          Tbilisi, Georgia
        </span>
        <nav aria-label="Home page">
          <a href="#order">Work</a>
          <a href="#tools">Tools</a>
          <a href="#training">Certificates</a>
          <a href="#about">About</a>
        </nav>
        <Theme />
      </header>
      <main>
        <div className="pspread">
          <h1>
            Paata
            <br /> Bugianishvili
          </h1>
          <div className="plead">
            <b>Senior QA Engineer &amp; QA Lead</b>
            <p>
              I test trading software and help teams decide when it’s safe to
              release.
            </p>
            <div className="entryLinks">
              <a href="#compare">Compare orders ↓</a>
              <a href="#release">Release decision ↓</a>
            </div>
          </div>
        </div>
        <CaseStudy />
        <Investigation />
        <ReleaseReview />
        <History />
        <AIReview />
        <Skills />
        <Training />
        <section className="who" id="about" aria-labelledby="bio-title">
          <Skyline />
          <div>
            <h2 id="bio-title">A little about me</h2>
            <p>
              I’m Paata, a Senior QA Engineer and QA Lead based in Tbilisi,
              Georgia. I work across trading platforms and e-commerce. I like
              following a bug from the first click to the database, then working
              with the team to decide what needs to change before release.
            </p>
            <a
              href="https://www.linkedin.com/in/paata-bugianishvili/"
              target="_blank"
              rel="noopener noreferrer"
            >
              Find me on LinkedIn ↗
            </a>
          </div>
        </section>
      </main>
      <footer className="post">
        <span>Paata Bugianishvili</span>
        <a href="#top">Back to top ↑</a>
      </footer>
    </>
  )
}
