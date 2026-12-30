/**
 * Server-only helper for secure Gemini API image understanding.
 * Reads GEMINI_API_KEY strictly on the server (never NEXT_PUBLIC_).
 */
export function resolveGeminiConfig() {
  const rawKey = process.env.GEMINI_API_KEY ?? ''
  const isPlaceholder =
    !rawKey || rawKey.trim() === '' || rawKey.trim() === 'your_gemini_api_key_here'
  return {
    apiKey: isPlaceholder ? '' : rawKey.trim(),
    model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  }
}

export async function callGeminiJson({ apiKey, model, parts, temperature = 0.15 }) {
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
