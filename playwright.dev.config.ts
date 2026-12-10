/**
 * Playwright against the Vite DEV server, for harness pages under dev/ (not part of the build).
 * Run: npx playwright test -c playwright.dev.config.ts
 * Set SKETCH_ARTIFACTS=/some/dir to also save screenshots + cleaned JPEGs there.
 */
import { defineConfig, devices } from '@playwright/test'

const PORT = 5291

export default defineConfig({
  testDir: './e2e',
  testMatch: ['sketch.spec.ts'],
  fullyParallel: false,
  workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}/comic_studio/`,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'dev-harness', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } }],
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/comic_studio/dev/sketch.html`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
