import { NextResponse } from 'next/server'
import { callGeminiJson, resolveGeminiConfig } from '@/lib/geminiServer'

export async function POST(request) {
  const { apiKey, model } = resolveGeminiConfig()
  if (!apiKey) {
    return NextResponse.json({
      configured: false,
      model,
      reason: 'GEMINI_API_KEY is not configured yet. Add your real key to the root .env file.',
    })
  }

  try {
    const body = await request.json().catch(() => ({}))
    const { imageBase64, mimeType = 'image/jpeg' } = body

    if (!imageBase64 || typeof imageBase64 !== 'string') {
      return NextResponse.json({ error: 'Missing imageBase64 payload.' }, { status: 400 })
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

    return NextResponse.json({ configured: true, model, analysis })
  } catch (err) {
    return NextResponse.json(
      {
        configured: true,
        model,
        error: err?.message || 'Server-side Gemini analysis failed.',
      },
      { status: err?.statusCode || 500 },
    )
  }
}
