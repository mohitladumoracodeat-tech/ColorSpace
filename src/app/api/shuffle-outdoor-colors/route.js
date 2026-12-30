import { NextResponse } from 'next/server'
import { callGeminiJson, resolveGeminiConfig } from '@/lib/geminiServer'

export async function POST(request) {
  const { apiKey, model } = resolveGeminiConfig()
  if (!apiKey) {
    return NextResponse.json({
      configured: false,
      model,
      reason:
        'GEMINI_API_KEY is not configured yet. Add your key in .env to enable Gemini-powered suggestions.',
    })
  }

  try {
    const body = await request.json().catch(() => ({}))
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

    return NextResponse.json({ configured: true, model, result })
  } catch (err) {
    return NextResponse.json(
      {
        configured: true,
        model,
        error: err?.message || 'Server-side Gemini shuffle failed.',
      },
      { status: err?.statusCode || 500 },
    )
  }
}
