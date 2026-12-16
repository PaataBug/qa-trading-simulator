import { Theme } from './Theme'
import { AIReview } from './AIReview'
export function InvestigationEntry() {
  return (
    <main className="entry">
      <header>
        <a href="../index.html">← Paata Bugianishvili</a>
        <span>Quality Engineering Portfolio</span>
        <Theme />
      </header>
      <AIReview standalone />
      <footer>
        <a href="../index.html#compare">Compare the original orders →</a>
      </footer>
    </main>
  )
}
