/**
 * Server-side middleware for secure Gemini API image understanding.
 * Reads GEMINI_API_KEY strictly on the server (via Vite loadEnv or process.env).
 * Never exposes the key to frontend code, VITE_ variables, URLs, or logs.
 */
export function geminiAnalyzePlugin(options = {}) {
  const attachMiddleware = (server) => {
    server.middlewares.use('/api/analyze-room', async (req, res) => {
      res.setHeader('Content-Type', 'application/json')

      if (req.method !== 'POST') {
        res.statusCode = 405
        res.end(JSON.stringify({ error: 'Method not allowed' }))
        return
      }

      const rawKey = options.apiKey ?? process.env.GEMINI_API_KEY ?? ''
      const isPlaceholder =
        !rawKey || rawKey.trim() === '' || rawKey.trim() === 'your_gemini_api_key_here'
      const apiKey = isPlaceholder ? '' : rawKey.trim()
      const model = options.model || process.env.GEMINI_MODEL || 'gemini-2.5-flash'

      if (!apiKey) {
        res.statusCode = 200
        res.end(
          JSON.stringify({
            configured: false,
            model,
            reason:
              'GEMINI_API_KEY is not configured yet. Add your real key to the root .env file.',
          }),
        )
        return
      }

      try {
        const chunks = []
        for await (const chunk of req) {
          chunks.push(chunk)
        }
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
        const { imageBase64, mimeType = 'image/jpeg' } = body

        if (!imageBase64 || typeof imageBase64 !== 'string') {
          res.statusCode = 400
          res.end(JSON.stringify({ error: 'Missing imageBase64 payload.' }))
          return
        }

        const prompt = [
          'Analyze this interior room photograph for a wall paint visualizer.',
          'Return ONLY valid JSON with this exact shape:',
          '{',
          '  "walls": ["Front Wall", "Left Wall", "Right Wall"],',
          '  "hasCeiling": true,',
          '  "protectedObjects": ["AC unit", "painting", "curtain", "sofa", "window", "door", "lamp", "switchboard", "clock", "TV", "shelf", "fan", "floor"]',
          '}',
          'List only walls and protected objects that are actually visible in this photo.',
        ].join('\n')

        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: prompt },
                  {
                    inlineData: {
                      mimeType,
                      data: imageBase64,
                    },
                  },
                ],
              },
            ],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0.1,
            },
          }),
        })

        if (!response.ok) {
          res.statusCode = response.status
          res.end(
            JSON.stringify({
              configured: true,
              model,
              error: `Gemini API returned HTTP ${response.status}.`,
            }),
          )
          return
        }

        const data = await response.json()
        const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}'
        let parsed = null
        try {
          parsed = JSON.parse(rawText)
        } catch {
          parsed = { raw: rawText }
        }

        res.statusCode = 200
        res.end(
          JSON.stringify({
            configured: true,
            model,
            analysis: parsed,
          }),
        )
      } catch {
        res.statusCode = 500
        res.end(
          JSON.stringify({
            configured: true,
            error: 'Server-side Gemini analysis failed.',
          }),
        )
      }
    })
  }

  return {
    name: 'colorspace-gemini-analyze-middleware',
    configureServer: attachMiddleware,
    configurePreviewServer: attachMiddleware,
  }
}
