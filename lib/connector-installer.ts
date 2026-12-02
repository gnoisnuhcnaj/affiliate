import 'server-only'
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

// Only a reviewed version from the private release bucket; never a client-supplied key.
function releaseConfig() {
  const { CONNECTOR_RELEASE_VERSION: version, CONNECTOR_RELEASE_BUCKET: bucket, CONNECTOR_RELEASE_ENDPOINT: endpoint, CONNECTOR_RELEASE_ACCESS_KEY_ID: accessKeyId, CONNECTOR_RELEASE_SECRET_ACCESS_KEY: secretAccessKey } = process.env
  if (!version || !/^\d+\.\d+\.\d+$/.test(version) || !bucket || !endpoint?.startsWith('https://') || !accessKeyId || !secretAccessKey) return null
  return { version, bucket, endpoint, accessKeyId, secretAccessKey }
}

export function connectorInstallerVersion() { return releaseConfig()?.version ?? null }

export async function connectorInstallerDownload() {
  const config = releaseConfig()
  if (!config) return null
  const { version, bucket, endpoint, accessKeyId, secretAccessKey } = config
  const filename = `Affiliate-Phone-Connector-${version}-win-x64.exe`
  const client = new S3Client({ region: 'auto', endpoint, credentials: { accessKeyId, secretAccessKey } })
  try {
    return await getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: `windows/${version}/${filename}`, ResponseContentDisposition: `attachment; filename="${filename}"` }), { expiresIn: 120 })
  } finally { client.destroy() }
}
