import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import tseslint from 'typescript-eslint'

/** Globals that must never appear in src/core (pure TS, no DOM/canvas/browser APIs). */
const CORE_FORBIDDEN_GLOBALS = [
  'window', 'document', 'navigator', 'self', 'globalThis', 'localStorage', 'sessionStorage',
  'indexedDB', 'location', 'fetch', 'Image', 'ImageData', 'ImageBitmap', 'createImageBitmap',
  'HTMLElement', 'HTMLCanvasElement', 'OffscreenCanvas', 'CanvasRenderingContext2D',
  'OffscreenCanvasRenderingContext2D', 'Path2D', 'Blob', 'File', 'FileReader', 'Worker',
  'requestAnimationFrame', 'performance',
].map((name) => ({ name, message: 'src/core must stay pure TS: no DOM/canvas/browser globals.' }))

export default tseslint.config(
  { ignores: ['.claude', 'dist', 'dev-dist', 'node_modules', 'playwright-report', 'test-results'] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: { ecmaVersion: 2023, globals: { ...globals.browser, ...globals.worker } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['src/core/**/*.ts'],
    ignores: ['src/core/**/*.test.ts'],
    languageOptions: { globals: { ...globals.es2023 } },
    rules: {
      'no-restricted-globals': ['error', ...CORE_FORBIDDEN_GLOBALS],
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['react', 'react/*', 'react-dom', 'react-dom/*', 'zustand', 'zustand/*', 'zundo', 'idb', 'jszip', 'pdf-lib'],
            message: 'src/core must not depend on UI/storage/export libraries.' },
          { group: ['**/ui/**', '**/render/**', '**/input/**', '**/storage/**', '**/workers/**', '../../*'],
            message: 'src/core may only import from within src/core.' },
        ],
      }],
    },
  },
  {
    files: ['*.config.{ts,js}', 'e2e/**/*.ts'],
    languageOptions: { globals: { ...globals.node } },
  },
)
