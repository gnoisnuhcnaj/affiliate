import { nativeControlAuthorizationServerMetadata, withNativeControlMetadata } from '@/lib/agent-mcp/native-control-metadata'

/** Path-scoped authorization server metadata: RFC 8414 locates it at
 * /.well-known/oauth-authorization-server + issuer path (/api/agent-mcp/native).
 */
export const dynamic = 'force-dynamic'
export async function GET() { return withNativeControlMetadata(nativeControlAuthorizationServerMetadata) }
