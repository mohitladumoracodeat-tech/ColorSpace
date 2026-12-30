/**
 * Server-side middleware for secure Gemini API image understanding.
 * Reads GEMINI_API_KEY strictly on the server (via Vite loadEnv or process.env).
 * Never exposes the key to frontend code, VITE_ variables, URLs, or logs.
 */

function resolveGeminiConfig(options = {}) {
  const rawKey = options.apiKey ?? process.env.GEMINI_API_KEY ?? ''
  const isPlaceholder =
    !rawKey || rawKey.trim() === '' || rawKey.trim() === 'your_gemini_api_key_here'
  return {
    apiKey: isPlaceholder ? '' : rawKey.trim(),
    model: options.model || process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  }
}

async function readJsonBody(req) {
  const chunks = []
  for await (const chunk of req) {
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
}

async function callGeminiJson({ apiKey, model, parts, temperature = 0.15 }) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      contents: [{ parts }],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature,
      },
    }),
  })

  if (!response.ok) {
    const err = new Error(`Gemini API returned HTTP ${response.status}.`)
    err.statusCode = response.status
    throw err
  }

  const data = await response.json()
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}'
  try {
    return JSON.parse(rawText)
  } catch {
    return { raw: rawText }
  }
}

export function geminiAnalyzePlugin(options = {}) {
  const attachMiddleware = (server) => {
    // 1. Existing Indoor Room Analysis
    server.middlewares.use('/api/analyze-room', async (req, res) => {
      res.setHeader('Content-Type', 'application/json')
      if (req.method !== 'POST') {
        res.statusCode = 405
        res.end(JSON.stringify({ error: 'Method not allowed' }))
        return
      }

      const { apiKey, model } = resolveGeminiConfig(options)
      if (!apiKey) {
        res.statusCode = 200
        res.end(
          JSON.stringify({
            configured: false,
            model,
            reason: 'GEMINI_API_KEY is not configured yet. Add your real key to the root .env file.',
          }),
        )
        return
      }

      try {
        const body = await readJsonBody(req)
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

        const analysis = await callGeminiJson({
          apiKey,
          model,
          temperature: 0.1,
          parts: [{ text: prompt }, { inlineData: { mimeType, data: imageBase64 } }],
        })

        res.statusCode = 200
        res.end(JSON.stringify({ configured: true, model, analysis }))
      } catch (err) {
        res.statusCode = err?.statusCode || 500
        res.end(
          JSON.stringify({
            configured: true,
            model,
            error: err?.message || 'Server-side Gemini analysis failed.',
          }),
        )
      }
    })

    // 2. Outdoor Exterior Building Analysis
    server.middlewares.use('/api/analyze-outdoor', async (req, res) => {
      res.setHeader('Content-Type', 'application/json')
      if (req.method !== 'POST') {
        res.statusCode = 405
        res.end(JSON.stringify({ error: 'Method not allowed' }))
        return
      }

      const { apiKey, model } = resolveGeminiConfig(options)
      if (!apiKey) {
        res.statusCode = 200
        res.end(
          JSON.stringify({
            configured: false,
            model,
            reason: 'GEMINI_API_KEY is not configured yet. Using local exterior segmentation + Paint Library harmony.',
          }),
        )
        return
      }

      try {
        const body = await readJsonBody(req)
        const { imageBase64, mimeType = 'image/jpeg' } = body
        if (!imageBase64 || typeof imageBase64 !== 'string') {
          res.statusCode = 400
          res.end(JSON.stringify({ error: 'Missing imageBase64 payload.' }))
          return
        }

        const prompt = [
          'Analyze this exterior building photograph for a 2D exterior paint visualizer.',
          'List ONLY surfaces and objects actually visible in this photo. Do NOT invent hidden walls.',
          'Return ONLY valid JSON with this exact shape:',
          '{',
          '  "architecturalStyle": "Modern" | "Contemporary" | "Classic" | "Minimalist" | "Traditional" | "Villa",',
          '  "visibleSurfaces": ["Main Exterior Wall", "Front Elevation", "Left Side Wall", "Right Side Wall", "Balcony Wall", "Pillars / Columns", "Borders / Trims", "Parapet Wall", "Roof Exterior", "Boundary Wall", "Gate", "Window Frames", "Main Door"],',
          '  "protectedObjects": ["window glass", "plants", "trees", "sky", "vehicles", "people", "wires", "lights", "nameplate", "glass railing"],',
          '  "existingColorsSummary": "short description of current visible exterior colors",',
          '  "lightingCondition": "bright daylight" | "overcast" | "warm sunset" | "shaded"',
          '}',
        ].join('\n')

        const analysis = await callGeminiJson({
          apiKey,
          model,
          temperature: 0.1,
          parts: [{ text: prompt }, { inlineData: { mimeType, data: imageBase64 } }],
        })

        res.statusCode = 200
        res.end(JSON.stringify({ configured: true, model, analysis }))
      } catch (err) {
        res.statusCode = err?.statusCode || 500
        res.end(
          JSON.stringify({
            configured: true,
            model,
            error: err?.message || 'Server-side Gemini outdoor analysis failed.',
          }),
        )
      }
    })

    // 3. Outdoor AI + Paint Color Library 3-Combination Shuffle
    server.middlewares.use('/api/shuffle-outdoor-colors', async (req, res) => {
      res.setHeader('Content-Type', 'application/json')
      if (req.method !== 'POST') {
        res.statusCode = 405
        res.end(JSON.stringify({ error: 'Method not allowed' }))
        return
      }

      const { apiKey, model } = resolveGeminiConfig(options)
      if (!apiKey) {
        res.statusCode = 200
        res.end(
          JSON.stringify({
            configured: false,
            model,
            reason: 'GEMINI_API_KEY is not configured yet. Add your key in .env to enable Gemini-powered suggestions.',
          }),
        )
        return
      }

      try {
        const body = await readJsonBody(req)
        const {
          surfaces = [],
          lockedColors = {},
          stylePreference = 'Auto',
          analysis = null,
          palette = [],
          previousSignatures = [],
        } = body

        const prompt = [
          'You are an expert exterior architectural color consultant.',
          'Generate EXACTLY 3 meaningfully different exterior paint color combinations.',
          'CRITICAL RULES:',
          '1. Every color MUST come strictly from the provided Paint Color Library (use its exact "id").',
          '2. Do NOT assign colors to surfaces not listed in `surfaces`.',
          '3. Keep every surface listed in `lockedColors` strictly at its locked color id.',
          '4. Avoid repeating any signature in `previousSignatures`.',
          '5. Use harmonious, realistic exterior palettes (do NOT paint every surface dark).',
          `Style preference: ${stylePreference}`,
          `Building analysis: ${JSON.stringify(analysis || {})}`,
          `Eligible surfaces: ${JSON.stringify(surfaces)}`,
          `Locked colors: ${JSON.stringify(lockedColors)}`,
          `Previous combination signatures to avoid: ${JSON.stringify(previousSignatures)}`,
          `Paint Color Library: ${JSON.stringify(palette)}`,
          'Return ONLY valid JSON with this exact shape:',
          '{',
          '  "combinations": [',
          '    {',
          '      "name": "Modern Minimal",',
          '      "style": "Modern",',
          '      "assignments": { "<surfaceId>": "<paletteColorId>" }',
          '    }',
          '  ]',
          '}',
          'The "combinations" array MUST have length exactly 3.',
        ].join('\n')

        const result = await callGeminiJson({
          apiKey,
          model,
          temperature: 0.75,
          parts: [{ text: prompt }],
        })

        res.statusCode = 200
        res.end(JSON.stringify({ configured: true, model, result }))
      } catch (err) {
        res.statusCode = err?.statusCode || 500
        res.end(
          JSON.stringify({
            configured: true,
            model,
            error: err?.message || 'Server-side Gemini shuffle failed.',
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
