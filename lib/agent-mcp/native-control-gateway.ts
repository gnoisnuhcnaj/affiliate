import 'server-only'
import { and, eq, inArray } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { workspaceDevices } from '@/db/schema'
import { AGENT_CONTROL_SCOPE } from '@/lib/agent-auth/contract'
import { withAgentAccessToken } from '@/lib/agent-auth/access-tokens'
import type { NativeMobileSession } from '@/connector/protocol/native-mobile-session'
import { createNativeCalibrationMcpTools } from './native-calibration-tools'
import { combineNativeLocalTools, createNativeFlowMcpTools, type FlowToolPrincipal } from './native-flow-tools'
import { createLearningTapGuard } from './native-tap-guard'
import { createNativeWebsiteMcpTools } from './native-website-tools'
import { createNativeClientSessionStore, NativeAuthError, NativeConnectorUnavailableError } from './native-client-sessions'
import { handleNativeLifecycle } from './native-lifecycle'
import { handleNativeUserRequest } from './native-user-http'
import { selectNativeConnector } from './native-control-connector'
import { nativeControlCapabilities } from './native-control-consent'
import { includeNewPhones } from '@/lib/agent-all-phones'
import { resolveAgentCredential } from '@/lib/agent-auth/runtime'
import { withWorkspaceTransaction } from '@/lib/workspaces/transaction'
import type { NativeControlRuntime } from './native-control-runtime'

const PHONES_FRESH_MS = 15_000
const phonesCheckedAt = new WeakMap<DbConnection, number>()

/** A phone plugged in a moment ago should work in a chat that is already open. */
async function refreshPhones(appDb: DbConnection, workspaceId: string) {
  if (Date.now() - (phonesCheckedAt.get(appDb) ?? 0) < PHONES_FRESH_MS) return
  phonesCheckedAt.set(appDb, Date.now())
  // Agents keep the phones they had if this fails.
  await includeNewPhones(appDb, workspaceId).catch(error => console.error('[agent-all-phones]', error))
}

/** Native control gateway composition. The exact delegated connector is selected server-side;
 * every request revalidates the stored client session, grant, device freshness and bridge.
 * It mounts only behind the explicit native-control configuration. It is its own OAuth resource
 * (/api/agent-mcp/native), so a control grant is never accepted by the read-only inventory
 * endpoint and a read credential is rejected here by the control-scope check.
 */
export async function handleNativeControlGateway(
  request: Request,
  runtime: NativeControlRuntime,
  options?: { appDb?: DbConnection; phonePatienceMs?: number },
): Promise<Response> {
  const { binding, user } = runtime
  if (options?.appDb) await refreshPhones(options.appDb, binding.workspaceId)
  const store = createNativeClientSessionStore(user, binding.origin)
  const localTools = options?.appDb
    ? combineNativeLocalTools<FlowToolPrincipal>(
        createNativeCalibrationMcpTools({ appDb: options.appDb, workspaceId: binding.workspaceId }),
        createNativeFlowMcpTools({ appDb: options.appDb, workspaceId: binding.workspaceId }),
        createNativeWebsiteMcpTools({ appDb: options.appDb }),
      )
    : undefined
  const guard = options?.appDb
    ? createLearningTapGuard({ appDb: options.appDb, workspaceId: binding.workspaceId })
    : undefined
  const response = await handleNativeLifecycle(request, {
    origin: binding.origin,
    phonePatienceMs: options?.phonePatienceMs,
    store,
    selectConnector: async (token: string): Promise<NativeMobileSession> => {
      let context: Awaited<ReturnType<typeof resolveAgentCredential>>
      try {
        context = await resolveAgentCredential(user, 'access', token)
      } catch (error) {
        throw new NativeAuthError(error instanceof Error ? error.message : 'Native credential unavailable')
      }
      if (context.workspaceId !== binding.workspaceId) throw new NativeAuthError('Native control workspace mismatch')
      let authPassed = false
      try {
        return await withWorkspaceTransaction(user, context.principal, binding.workspaceId, async tx => {
          await withAgentAccessToken(tx, context.principal, binding.workspaceId, token, binding.origin, Date.now(), AGENT_CONTROL_SCOPE, async () => {
            authPassed = true
          })
          return selectNativeConnector(user, context.principal, binding.workspaceId, context.delegationId, binding.origin, { transaction: run => run(tx) })
        })
      } catch (error) {
        if (authPassed) throw error
        throw new NativeAuthError(error instanceof Error ? error.message : 'Native credential unavailable')
      }
    },
    initializationInstructions: async (token, connector) => {
      let context: Awaited<ReturnType<typeof resolveAgentCredential>>
      try {
        context = await resolveAgentCredential(user, 'access', token)
      } catch (error) {
        throw new NativeAuthError(error instanceof Error ? error.message : 'Native credential unavailable')
      }
      if (context.workspaceId !== binding.workspaceId) throw new NativeAuthError('Native control workspace mismatch')
      let authPassed = false
      try {
        return await withWorkspaceTransaction(user, context.principal, binding.workspaceId, tx =>
          withAgentAccessToken(tx, context.principal, binding.workspaceId, token, binding.origin, Date.now(), AGENT_CONTROL_SCOPE, async (scoped, _grant, approved) => {
            authPassed = true
            const onlineApproved = approved.filter(device => device.online)
            if (onlineApproved.length === 0) throw new NativeConnectorUnavailableError('Native delegated device unavailable')
            const devices = await scoped
              .select({ serial: workspaceDevices.serial })
              .from(workspaceDevices)
              .where(
                and(
                  eq(workspaceDevices.workspaceId, binding.workspaceId),
                  inArray(workspaceDevices.id, onlineApproved.map(entry => entry.deviceId)),
                  eq(workspaceDevices.bridgeId, connector.bridgeId),
                ),
              )
            const serials = [...new Set(devices.map(device => device.serial))].sort()
            if (serials.length === 0) throw new NativeConnectorUnavailableError('Native delegated device unavailable')
            const calibrationHint = localTools
              ? ' To calibrate or repair a phone for uploading a video (any platform) or reading Shopee post performance, call livou_try_phone_flow first: the phone replays the best known steps by itself in about two minutes. Follow it with livou_get_phone_try and correct only the step it names. Explore by hand with livou_start_phone_flow only if that is not enough. Single built-in button patterns can still be tuned: inspect recent errors with livou_get_mobile_calibration, dry-run candidates with livou_diagnose_mobile_screen, and save them with livou_update_mobile_calibration. For website data use livou_list_content, livou_list_products, livou_list_accounts and livou_list_uploads.'
              : ''
            const deviceHint = serials.length === 1
              ? `Delegated Android device serial: ${JSON.stringify(serials[0])}.`
              : `Delegated online Android device serials (${serials.length}): ${serials.map(serial => JSON.stringify(serial)).join(', ')}.`
            return `${deviceHint} You may call mobile_list_available_devices or pass a delegated device serial directly. Relative file paths resolve inside the connector workspace directory.${calibrationHint}`
          }),
        )
      } catch (error) {
        if (authPassed) throw error
        throw new NativeAuthError(error instanceof Error ? error.message : 'Native credential unavailable')
      }
    },
    dispatch: async (incoming, verified) => {
      const response = await handleNativeUserRequest(incoming, {
        db: user,
        origin: binding.origin,
        resolveSession: async () => {
          if (verified.connectorSession.workspaceId !== binding.workspaceId) return null
          return verified
        },
        capabilities: nativeControlCapabilities(binding),
        timeoutMs: 120_000,
        pollMs: 500,
        reviewOperations: false,
        phonePatienceMs: options?.phonePatienceMs,
        ...(localTools ? { localTools } : {}),
        ...(guard ? { guard } : {}),
      })
      return response
    },
  })
  if (response.status === 401) {
    response.headers.set('WWW-Authenticate', `Bearer resource_metadata="${binding.origin}/.well-known/oauth-protected-resource/api/agent-mcp/native", scope="devices:control"`)
  }
  return response
}
