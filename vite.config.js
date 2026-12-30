import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { geminiAnalyzePlugin } from './server/geminiMiddleware.js'

export default defineConfig(({ mode }) => {
  // Load ALL env vars strictly inside Node (server-side config only).
  // Non-VITE_ variables are NEVER injected into frontend bundles or import.meta.env.
  const serverEnv = loadEnv(mode, process.cwd(), '')

  return {
    plugins: [
      react(),
      tailwindcss(),
      geminiAnalyzePlugin({
        apiKey: serverEnv.GEMINI_API_KEY || process.env.GEMINI_API_KEY,
        model: serverEnv.GEMINI_MODEL || process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
      }),
    ],
  }
})
