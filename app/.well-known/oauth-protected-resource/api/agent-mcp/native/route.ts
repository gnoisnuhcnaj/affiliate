import { nativeControlProtectedResourceMetadata, withNativeControlMetadata } from '@/lib/agent-mcp/native-control-metadata'

export const dynamic = 'force-dynamic'
export async function GET() { return withNativeControlMetadata(nativeControlProtectedResourceMetadata) }
