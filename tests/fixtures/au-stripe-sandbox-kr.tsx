import { createRoot } from 'react-dom/client'
import '../../src/index.css'
import { LookupPage } from '../../src/pages/LookupPage'
import { marketConfig } from '../../src/lib/market'
import { isAppwriteConfigured } from '../../src/lib/appwrite'

if (marketConfig.market !== 'KR' || isAppwriteConfigured) throw Error('KR isolation required')
createRoot(document.getElementById('root')!).render(<>
  <a href="/cart">KR · 로컬 조회 화면 · AU Sandbox로 돌아가기</a>
  <LookupPage language="ko" setLanguage={() => {}} navigate={() => {}} cartItemCount={0} />
</>)
