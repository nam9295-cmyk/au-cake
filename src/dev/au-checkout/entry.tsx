import { createRoot } from 'react-dom/client'
import { PreviewApp } from './PreviewApp'
import '../../styles/au-checkout.css'

createRoot(document.getElementById('preview')!).render(<PreviewApp />)
