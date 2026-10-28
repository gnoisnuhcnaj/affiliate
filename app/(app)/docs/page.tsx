import Link from 'next/link'
import { MobileNavigationAvatar } from '@/components/mobile-navigation'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import spec from '@/docs/openapi.json'
import { requirePageAccess } from '@/lib/page-access'

export const dynamic = 'force-dynamic'

// ─── Minimal structural types for the imported OpenAPI 3.1 spec ──────────────

type Schema = {
  type?: string
  format?: string
  description?: string
  examples?: unknown[]
  minimum?: number
  maximum?: number
  default?: number
  properties?: Record<string, Schema>
  required?: string[]
  items?: Schema
  $ref?: string
  additionalProperties?: boolean
}

type Response = {
  description?: string
  content?: Record<string, { schema?: Schema; examples?: Record<string, { value: unknown }> }>
}

type Operation = {
  operationId?: string
  summary?: string
  description?: string
  tags?: string[]
  parameters?: Array<{ name: string; in: string; required?: boolean; description?: string; schema?: Schema }>
  requestBody?: { required?: boolean; content?: Record<string, { schema?: Schema; examples?: Record<string, { value: unknown }> }> }
  responses?: Record<string, Response>
}

// ─── Rendering helpers ────────────────────────────────────────────────────────

/** Resolve a `$ref` like "#/components/schemas/Metrics" against the spec. */
function resolveRef(schema: Schema | undefined): Schema | undefined {
  if (!schema?.$ref) return schema
  const name = schema.$ref.split('/').at(-1)
  if (!name) return schema
  return (spec.components?.schemas as unknown as Record<string, Schema> | undefined)?.[name] ?? schema
}

/** Human-readable type of a schema, e.g. `Photo[]`, `integer`, `object`. */
function typeLabel(schema: Schema | undefined): string {
  const resolved = resolveRef(schema)
  if (!resolved) return '—'
  if (resolved.$ref) {
    const name = resolved.$ref.split('/').at(-1) ?? 'object'
    return schema?.type === 'array' || schema?.items ? `${name}[]` : name
  }
  if (resolved.type === 'array') {
    const item = resolveRef(resolved.items)
    const itemName = item?.$ref ? (item.$ref.split('/').at(-1) ?? 'item') : (item?.type ?? 'item')
    return `${itemName}[]`
  }
  return resolved.type ?? 'object'
}

/** Shared schema for the two multipart/binary-bearing endpoints — $ref chains stay flat. */
function refName(schema: Schema | undefined): string | undefined {
  const resolved = resolveRef(schema)
  return resolved?.$ref ? resolved.$ref.split('/').at(-1) : undefined
}

const METHOD_STYLES: Record<string, string> = {
  GET: 'bg-emerald-600/10 text-emerald-700 dark:text-emerald-400',
  POST: 'bg-blue-600/10 text-blue-700 dark:text-blue-400',
  PATCH: 'bg-amber-600/10 text-amber-700 dark:text-amber-400',
  DELETE: 'bg-red-600/10 text-red-700 dark:text-red-400',
}

function MethodBadge({ method }: { method: string }) {
  return (
    <Badge variant="outline" className={`border-transparent font-mono font-semibold ${METHOD_STYLES[method] ?? ''}`}>
      {method}
    </Badge>
  )
}

function ExampleBlock({ value }: { value: unknown }) {
  return (
    <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs leading-relaxed">
      {JSON.stringify(value, null, 2)}
    </pre>
  )
}

/** Object-schema properties as a table: name, type, required, description. */
function SchemaTable({ schema }: { schema: Schema }) {
  const required = new Set(schema.required ?? [])
  const entries = Object.entries(schema.properties ?? {})
  if (entries.length === 0) return null
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Field</TableHead>
          <TableHead>Tipe</TableHead>
          <TableHead>Wajib</TableHead>
          <TableHead>Deskripsi</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {entries.map(([name, field]) => {
          const resolved = resolveRef(field)
          const nestedRef = refName(field)
          return (
            <TableRow key={name}>
              <TableCell className="font-mono text-xs font-medium">{name}</TableCell>
              <TableCell className="whitespace-nowrap font-mono text-xs text-muted-foreground">{typeLabel(field)}</TableCell>
              <TableCell>
                {required.has(name) ? <Badge variant="secondary">wajib</Badge> : <span className="text-xs text-muted-foreground">opsional</span>}
              </TableCell>
              <TableCell className="max-w-[420px] text-sm text-muted-foreground">
                {resolved?.description ?? '—'}
                {nestedRef ? (
                  <>
                    {' '}
                    (lihat{' '}
                    <Link href={`#/schema-${nestedRef}`} className="text-primary underline-offset-2 hover:underline">
                      {nestedRef}
                    </Link>
                    )
                  </>
                ) : null}
                {resolved?.examples?.length ? (
                  <span className="mt-1 block font-mono text-xs">
                    {typeof resolved.examples[0] === 'string' ? resolved.examples[0] : JSON.stringify(resolved.examples[0])}
                  </span>
                ) : null}
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default async function DocsPage() {
  await requirePageAccess('/docs')
  const paths = spec.paths as Record<string, Record<string, Operation>>
  const tags = spec.tags ?? []
  const componentName = (name: string) => `schema-${name}`

  // Group operations by their first tag, keeping spec order within a group.
  const operations: Array<{ method: string; path: string; op: Operation }> = []
  for (const [path, methods] of Object.entries(paths)) {
    for (const [method, op] of Object.entries(methods)) {
      operations.push({ method: method.toUpperCase(), path, op })
    }
  }
  const groups = tags.map((tag) => ({
    tag,
    ops: operations.filter(({ op }) => (op.tags ?? []).includes(tag.name)),
  }))
  const ungrouped = operations.filter(({ op }) => (op.tags ?? []).every((t) => !tags.some((tag) => tag.name === t)))

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Documentation</h2>
          <p className="text-sm text-muted-foreground">{spec.info.description}</p>
        </div>
        <MobileNavigationAvatar />
      </div>

      {/* Overview: servers + auth */}
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Server</CardTitle>
            <CardDescription>Base URL untuk setiap request.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {spec.servers.map((server) => (
              <div key={server.url} className="flex items-center justify-between gap-2">
                <code className="text-sm">{server.url}</code>
                <span className="text-xs text-muted-foreground">{server.description}</span>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Autentikasi</CardTitle>
            <CardDescription>Wajib di setiap request.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <code className="rounded-md bg-muted px-2 py-1 font-mono text-xs">Authorization: Bearer &lt;AGENT_API_KEY&gt;</code>
            <p className="text-muted-foreground">{spec.components.securitySchemes.bearerAuth.description}</p>
          </CardContent>
        </Card>
      </div>

      {/* Endpoint index */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Daftar endpoint</CardTitle>
          <CardDescription>
            {operations.length} endpoint. Klik untuk lompat ke detailnya.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Method</TableHead>
                <TableHead>Path</TableHead>
                <TableHead>Ringkasan</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {operations.map(({ method, path, op }) => (
                <TableRow key={`${method} ${path}`}>
                  <TableCell>
                    <MethodBadge method={method} />
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    <Link href={`#op-${op.operationId}`} className="text-primary underline-offset-2 hover:underline">
                      {path}
                    </Link>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">{op.summary}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Detailed sections per tag group */}
      {[...groups, ...(ungrouped.length > 0 ? [{ tag: { name: 'Lainnya', description: '' }, ops: ungrouped }] : [])].map(({ tag, ops }) => (
        <div key={tag.name} className="flex flex-col gap-4">
          <div>
            <h3 className="text-lg font-semibold tracking-tight">{tag.name}</h3>
            {tag.description ? <p className="text-sm text-muted-foreground">{tag.description}</p> : null}
          </div>

          {ops.map(({ method, path, op }) => {
            const bodyContent = op.requestBody?.content?.['application/json']
            const formContent = op.requestBody?.content?.['multipart/form-data']
            const bodySchema = resolveRef(bodyContent?.schema)
            const bodyExample = Object.values(bodyContent?.examples ?? formContent?.examples ?? {})[0]?.value
            return (
              <Card key={`${method} ${path}`} id={`op-${op.operationId}`}>
                <CardHeader>
                  <div className="flex flex-wrap items-center gap-2">
                    <MethodBadge method={method} />
                    <code className="font-mono text-sm font-semibold">{path}</code>
                  </div>
                  <CardTitle className="text-base">{op.summary}</CardTitle>
                  {op.description ? <CardDescription className="text-sm leading-relaxed">{op.description}</CardDescription> : null}
                </CardHeader>
                <CardContent className="flex flex-col gap-5">
                  {op.parameters && op.parameters.length > 0 ? (
                    <div className="flex flex-col gap-2">
                      <h4 className="text-sm font-semibold">Parameter</h4>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Nama</TableHead>
                            <TableHead>Lokasi</TableHead>
                            <TableHead>Tipe</TableHead>
                            <TableHead>Wajib</TableHead>
                            <TableHead>Deskripsi</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {op.parameters.map((param) => (
                            <TableRow key={param.name}>
                              <TableCell className="font-mono text-xs font-medium">{param.name}</TableCell>
                              <TableCell className="font-mono text-xs text-muted-foreground">{param.in}</TableCell>
                              <TableCell className="font-mono text-xs text-muted-foreground">{typeLabel(param.schema)}</TableCell>
                              <TableCell>
                                {param.required ? <Badge variant="secondary">wajib</Badge> : <span className="text-xs text-muted-foreground">opsional</span>}
                              </TableCell>
                              <TableCell className="max-w-[420px] text-sm text-muted-foreground">{param.description ?? '—'}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  ) : null}

                  {bodySchema && bodySchema.properties ? (
                    <div className="flex flex-col gap-2">
                      <h4 className="text-sm font-semibold">Request body</h4>
                      <SchemaTable schema={bodySchema} />
                    </div>
                  ) : formContent ? (
                    <div className="flex flex-col gap-2">
                      <h4 className="text-sm font-semibold">Request body (multipart/form-data)</h4>
                      <SchemaTable schema={resolveRef(formContent.schema) ?? {}} />
                    </div>
                  ) : null}

                  {bodyExample !== undefined ? (
                    <div className="flex flex-col gap-2">
                      <h4 className="text-sm font-semibold">Contoh request body</h4>
                      <ExampleBlock value={bodyExample} />
                    </div>
                  ) : null}

                  <div className="flex flex-col gap-2">
                    <h4 className="text-sm font-semibold">Response</h4>
                    {Object.entries(op.responses ?? {}).map(([status, response]) => {
                      const content = response.content?.['application/json']
                      const examples = content?.examples
                      const exampleValue = examples ? Object.values(examples)[0]?.value : undefined
                      const schemaDesc = content?.schema?.$ref ? (content.schema.$ref.split('/').at(-1) ?? '') : ''
                      return (
                        <div key={status} className="flex flex-col gap-1.5">
                          <div className="flex items-center gap-2">
                            <Badge
                              variant={Number(status) < 300 ? 'secondary' : 'destructive'}
                              className="font-mono"
                            >
                              {status}
                            </Badge>
                            <span className="text-sm text-muted-foreground">
                              {response.description}
                              {schemaDesc ? (
                                <>
                                  {' '}
                                  (schema:{' '}
                                  <Link href={`#${componentName(schemaDesc)}`} className="text-primary underline-offset-2 hover:underline">
                                    {schemaDesc}
                                  </Link>
                                  )
                                </>
                              ) : null}
                            </span>
                          </div>
                          {exampleValue !== undefined ? <ExampleBlock value={exampleValue} /> : null}
                        </div>
                      )
                    })}
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      ))}

      {/* Shared schemas */}
      <Separator />
      <div className="flex flex-col gap-4">
        <div>
          <h3 className="text-lg font-semibold tracking-tight">Schema bersama</h3>
          <p className="text-sm text-muted-foreground">
            Struktur yang dirujuk beberapa endpoint lewat <code className="font-mono text-xs">$ref</code>.
          </p>
        </div>
        {Object.entries(spec.components.schemas as unknown as Record<string, Schema>).map(([name, schema]) => (
          <Card key={name} id={componentName(name)}>
            <CardHeader>
              <CardTitle className="font-mono text-base">{name}</CardTitle>
              {schema.description ? <CardDescription className="text-sm leading-relaxed">{schema.description}</CardDescription> : null}
            </CardHeader>
            {schema.properties ? (
              <CardContent>
                <SchemaTable schema={schema} />
              </CardContent>
            ) : null}
          </Card>
        ))}
      </div>
    </div>
  )
}
