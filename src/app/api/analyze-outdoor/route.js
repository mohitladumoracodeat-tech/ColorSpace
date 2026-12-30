import { NextResponse } from 'next/server'
import { callGeminiJson, resolveGeminiConfig } from '@/lib/geminiServer'

export async function POST(request) {
  const { apiKey, model } = resolveGeminiConfig()
  if (!apiKey) {
    return NextResponse.json({
      configured: false,
      model,
      reason:
        'GEMINI_API_KEY is not configured yet. Using local exterior segmentation + Paint Library harmony.',
    })
  }

  try {
    const body = await request.json().catch(() => ({}))
    const { imageBase64, mimeType = 'image/jpeg' } = body

    if (!imageBase64 || typeof imageBase64 !== 'string') {
      return NextResponse.json({ error: 'Missing imageBase64 payload.' }, { status: 400 })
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

    return NextResponse.json({ configured: true, model, analysis })
  } catch (err) {
    return NextResponse.json(
      {
        configured: true,
        model,
        error: err?.message || 'Server-side Gemini outdoor analysis failed.',
      },
      { status: err?.statusCode || 500 },
    )
  }
}
