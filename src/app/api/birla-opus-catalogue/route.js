import { NextResponse } from 'next/server'
import crypto from 'node:crypto'
import colours from '@/data/birla-opus/colours.json'
import categories from '@/data/birla-opus/categories.json'
import collections from '@/data/birla-opus/collections.json'

const VERSION = 'birla-opus-v1'
const PAYLOAD = JSON.stringify({
  version: VERSION,
  total: colours.length,
  categories,
  collections,
  colours,
})
const ETAG = `"${crypto.createHash('sha1').update(PAYLOAD).digest('hex').slice(0, 16)}"`

export async function GET(request) {
  const ifNoneMatch = request.headers.get('if-none-match')
  if (ifNoneMatch && ifNoneMatch === ETAG) {
    return new NextResponse(null, {
      status: 304,
      headers: {
        ETag: ETAG,
        'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
      },
    })
  }

  return new NextResponse(PAYLOAD, {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ETag: ETAG,
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    },
  })
}
