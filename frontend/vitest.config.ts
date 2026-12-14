import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import path from 'path'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './vitest.setup.ts',
    // Only *.test.* files belong to Vitest; Playwright owns e2e/*.spec.ts.
    include: ['**/*.test.{ts,tsx}'],
    exclude: ['**/node_modules/**', '**/.next/**', '**/coverage/**', 'e2e/**'],
    env: {
      NEXT_PUBLIC_API_URL: '/api',
      NODE_ENV: 'test',
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'lcov'],
      reportsDirectory: './coverage',
      // Ratchet these up as test coverage grows; they start below the current
      // level so the gate is green from day one.
      include: ['core/**/*.{ts,tsx}', 'lib/**/*.{ts,tsx}'],
      exclude: [
        '**/*.d.ts',
        '**/index.ts',
        'lib/env.ts',
        'lib/i18n/messages/**',
      ],
      thresholds: {
        lines: 40,
        functions: 40,
        statements: 40,
        branches: 30,
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './'),
    },
  },
})
