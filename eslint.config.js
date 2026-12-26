import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist', '.worktrees/**', '.journal-workspace/**']),
  {
    files: ['scripts/**/*.mjs', 'appwrite-functions/**/*.js'],
    languageOptions: {
      globals: globals.node,
    },
    rules: {
      ...js.configs.recommended.rules,
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', ignoreRestSiblings: true }],
      'no-return-assign': 'error',
      'no-throw-literal': 'error',
    },
  },
  {
    // These validators deliberately reject or strip control bytes.
    files: [
      'scripts/{journal-import,reservation-api-deploy-config,review-api-deploy-config}.mjs',
      'appwrite-functions/reservation-api/src/admin-members.js',
      'appwrite-functions/reservation-notification/src/{main,au-order-payment-email}.js',
      'appwrite-functions/review-api/src/{main,review-invite-email,review-reward-email}.js',
      'appwrite-functions/shared/{email-delivery-retry,email-delivery-sender,email-template-safety}.js',
    ],
    rules: { 'no-control-regex': 'off' },
  },
  // Preserve deployed hashes for the existing query quotes and null initializer.
  {
    files: ['appwrite-functions/booking-reminder/src/reminder-business.js'],
    rules: { 'no-useless-escape': 'off' },
  },
  {
    files: ['appwrite-functions/review-api/src/review-email-retry-actions.js'],
    rules: { 'no-useless-assignment': 'off' },
  },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
  },
])
