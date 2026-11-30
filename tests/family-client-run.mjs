// In-memory client build; no .env files, installations, network or worktree checkout.
import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { createRequire } from 'node:module'
const market = process.argv[2] || 'AU'
if (!['AU','KR','preview'].includes(market)) throw Error('Use AU, KR or preview')
const env = { VITE_MARKET: market === 'preview' ? 'AU' : market, ...(market === 'preview' ? {} : {
  VITE_APPWRITE_ENDPOINT: 'https://example.invalid/v1', VITE_APPWRITE_PROJECT_ID: 'test', VITE_APPWRITE_CAKE_DATABASE_ID: 'test', VITE_RESERVATION_API_MODE: 'all',
}) }
const old = '2b1be2c7bd18d490552959063c69d43250c8c3f1'
const {outputFiles} = await build({ entryPoints: ['tests/family-client-checkout.test.tsx'], write: false, bundle: true, platform: 'node', format: 'cjs', packages: 'external', jsx: 'automatic',
  define: { 'import.meta.env': JSON.stringify(env) }, loader: {'.webp':'empty','.svg':'empty','.png':'empty','.jpg':'empty'},
  plugins: [{ name: 'pre-family-writer', setup(b) {
    b.onResolve({filter:/^old-writer:/}, args => ({path: 'appwrite-functions/reservation-api/src/'+args.path.split(':')[1], namespace:'old'}))
    b.onResolve({filter:/^\./, namespace:'old'}, args => ({path:join(dirname(args.importer),args.path), namespace:'old'}))
    b.onResolve({filter:/^[^.]/, namespace:'old'}, args => ({path:args.path, external:true}))
    b.onLoad({filter:/.*/,namespace:'old'}, args => ({contents:execFileSync('git',['show',`${old}:${args.path}`],{encoding:'utf8'}),loader:args.path.endsWith('.json')?'json':'js'}))
  }}],
})
globalThis.fetch = async () => { throw Error('Network forbidden') }
new Function('require', outputFiles[0].text)(createRequire(resolve('package.json')))
