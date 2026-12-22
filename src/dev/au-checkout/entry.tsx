import { createRoot } from 'react-dom/client'
import { PreviewApp } from './PreviewApp'
import storefrontFonts from '../../styles/au-fonts.css?inline'
import '../../styles/au-phase1.css'
import '../../styles/au-pave-detail.css'
import '../../styles/au-detail-presentation.css'
import '../../styles/au-navigation.css'
import '../../styles/au-renewal.css'
import '../../styles/au-language.css'
import '../../styles/au-checkout.css'
import './preview.css'

// Only register local faces. The full storefront also declares a remote Korean font.
const localFaces = storefrontFonts.match(/@font-face\s*\{[^}]*\}/g)
  ?.filter(face => /url\(['"]?\/fonts\//.test(face)).join('\n')
createRoot(document.getElementById('preview')!).render(<><style>{localFaces}</style><PreviewApp /></>)
