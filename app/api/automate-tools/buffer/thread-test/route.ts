import { NextResponse } from 'next/server'

/** The explicitly approved live experiment has finished; never publish through it again. */
export function POST() {
  return NextResponse.json({ error: 'Eksperimen sudah selesai; gunakan alur publikasi Workspace' }, { status: 410 })
}

export function GET() {
  return NextResponse.json({ status: 'completed', externalLink: 'https://www.threads.com/@janxcxs/post/DeYQsq8kRU8' })
}
