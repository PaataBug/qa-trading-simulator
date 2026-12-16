import { hydrateRoot } from 'react-dom/client'
import { InvestigationEntry } from './InvestigationEntry'
hydrateRoot(document.getElementById('app')!, <InvestigationEntry />)
