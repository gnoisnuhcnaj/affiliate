import { creatorSpaceStream } from '@/lib/creator-space-stream'
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export function GET(request: Request) { return creatorSpaceStream(request, 'creator') }
