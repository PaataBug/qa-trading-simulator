import { hydrateRoot } from 'react-dom/client'
import { Home } from './Home'

hydrateRoot(document.getElementById('app')!, <Home />)
