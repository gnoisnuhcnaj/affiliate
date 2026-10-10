'use client'

import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Alert, AlertDescription, AlertTitle } from '@/components/reui/alert'
import { AUTOMATE_TOOLS_API, AUTOMATE_TOOLS_CONNECT_API, AUTOMATE_TOOLS_CONNECT_POLL_API } from '@/lib/api-paths'

/**
 * Authorise an Automate Tool from inside the app, without a terminal (ADR-0036).
 *
 * Before this, getting a PostNify key meant running `postnify auth:login` and
 * pasting the token — a shell in the path of a task the website can just do.
 *
 * ONE surface, complete the moment it opens: the code is requested as soon as the
 * dialog appears, so the name field, the code, the link and the waiting spinner
 * are all on screen together. There is no press between them — an earlier
 * revision gated the code behind a button, and the reveal that followed read as a
 * second dialog, which is the exact experience this shape removes.
 *
 * The flow is stateless from the server's point of view: this component holds the
 * `deviceCode` in memory and sends it back to poll, so there is no pending grant
 * to expire and closing the dialog abandons it by simply stopping.
 */

/**
 * One flat union rather than several booleans, so "loading AND showing an error"
 * is unrepresentable — the same shape the account-linking dialog uses for its
 * engine list.
 */
type ConnectState =
  | { status: 'idle' }
  | { status: 'starting' }
  | {
      status: 'waiting'
      userCode: string
      verificationUri: string
      deviceCode: string
      intervalMs: number
      /** Epoch ms after which the code is dead even if nobody said so. */
      expiresAt: number
    }
  | { status: 'granted' }
  | { status: 'expired' }
  | { status: 'denied'; message: string }
  | { status: 'vendor_error'; message: string }
  | { status: 'unavailable'; message: string }

/** Everything one poll step needs, so it can live outside the component. */
interface PollDeps {
  providerId: string
  /** False once the dialog closed or a newer attempt started. */
  alive: (runId: number) => boolean
  wait: (ms: number) => Promise<void>
  setState: (state: ConnectState) => void
  /** Ends the run and invalidates anything still scheduled. */
  stopPolling: () => void
  onConnected: () => void
  /**
   * Read at POLL time, never captured when the run starts: the field stays
   * editable while the operator approves on the vendor page, so the poll that
   * happens to land the grant is the one whose value gets stored.
   */
  getAccountName: () => string
}

/**
 * One poll, recursing while the answer is "keep waiting".
 *
 * Outside the component because it calls ITSELF — declared inside, the recursion
 * would close over a not-yet-initialised binding, which is also what the lint
 * rule about "accessed before declared" is catching.
 */
async function pollDeviceGrant(runId: number, deviceCode: string, intervalMs: number, deps: PollDeps): Promise<void> {
  if (!deps.alive(runId)) return
  await deps.wait(intervalMs)
  if (!deps.alive(runId)) return

  let res: Response
  try {
    // Provider id goes BETWEEN the base and the suffix — the route is
    // `/[providerId]/connect/poll`, not `/connect/poll/[providerId]`.
    res = await fetch(`${AUTOMATE_TOOLS_API}/${deps.providerId}/${AUTOMATE_TOOLS_CONNECT_POLL_API}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      // Read fresh on every poll: the operator may still be typing while the
      // vendor page is open, and whichever poll lands the grant is the one the
      // server stores the name from.
      body: JSON.stringify({ deviceCode, accountName: deps.getAccountName() }),
    })
  } catch {
    // A network blip mid-poll is not a verdict. Retry on the same cadence rather
    // than telling the operator the authorisation failed.
    if (deps.alive(runId)) void pollDeviceGrant(runId, deviceCode, intervalMs, deps)
    return
  }
  if (!deps.alive(runId)) return

  const data = (await res.json().catch(() => null)) as { kind?: string; error?: string } | null
  const kind = data?.kind ?? ''

  if (res.ok && kind === 'granted') {
    deps.setState({ status: 'granted' })
    deps.onConnected()
    return
  }
  if (res.ok && kind === 'pending') {
    // Still waiting — deliberately NOT a state change. From where the operator
    // sits, nothing has happened yet.
    void pollDeviceGrant(runId, deviceCode, intervalMs, deps)
    return
  }

  // Every other outcome is terminal: the code is spent either way, and polling a
  // spent code can only ever produce the same answer.
  deps.stopPolling()
  if (kind === 'expired' || res.status === 410) {
    deps.setState({ status: 'expired' })
    return
  }
  if (kind === 'engine_error') {
    // A transport problem rather than a refusal, but the run is over — the
    // operator starts a new code instead of waiting on a dead one.
    deps.setState({ status: 'vendor_error', message: data?.error ?? 'Tool tidak dapat dihubungi' })
    return
  }
  deps.setState({ status: 'denied', message: data?.error ?? 'Otorisasi ditolak' })
}

export function AutomateToolConnectDialog({
  providerId,
  label,
  open,
  onOpenChange,
  onConnected,
  accountName,
}: {
  providerId: string
  label: string
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Fires once the key is stored, so the keys dialog can refresh its status. */
  onConnected: () => void
  /**
   * The operator's own account name on this tool, typed during the flow.
   *
   * Asked HERE rather than on the card because this is the moment the operator
   * is already thinking about "which of our accounts is this" — asking it here
   * costs one field, and it leaves exactly one place in the UI where that
   * question can be answered.
   */
  accountName?: string | null
}) {
  const [state, setState] = useState<ConnectState>({ status: 'idle' })
  // Seeded from the card each time the dialog opens, so re-authorising an
  // already-named tool shows the name it has rather than an empty field.
  const [nameDraft, setNameDraft] = useState(accountName ?? '')
  /** True once the operator tried to leave for the vendor page with no name. */
  const [nameAttempted, setNameAttempted] = useState(false)
  /**
   * The draft as the polls see it. A ref because the poll runs on a timer outside
   * React: reading the state variable would freeze the name at whatever it was
   * when the run began, and the operator is free to type during the wait — the
   * name stored is the one held by the poll that happens to land the grant.
   */
  const nameRef = useRef(nameDraft)

  /**
   * Identifies the current run. Every start bumps it, so a poll belonging to a
   * finished or superseded attempt sees a mismatch and drops out — which is what
   * makes closing the dialog genuinely stop the flow rather than leave it to
   * write a credential unattended minutes later.
   */
  const runIdRef = useRef(0)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const stopPolling = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = null
    runIdRef.current += 1
  }, [])

  useEffect(() => stopPolling, [stopPolling])

  // Seeded on every OPEN, not at mount: re-authorising an already-named tool
  // shows the name it has, and a cancelled attempt does not leave yesterday's
  // typo in place for the next one.
  //
  // It hangs off the `open` prop because this dialog has no DialogTrigger — the
  // card sets `open` directly — so Radix never fires onOpenChange(true), and a
  // re-seed living there would simply never run. (It lived there until QC caught
  // a cancelled attempt's name coming back on reopen while the server held none.)
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!open) return
    setNameDraft(accountName ?? '')
    nameRef.current = accountName ?? ''
    setNameAttempted(false)
  }, [open, accountName])
  /* eslint-enable react-hooks/set-state-in-effect */

  /**
   * Holds the latest `beginGrant` for the auto-start effect below.
   *
   * A ref rather than a dependency: the parent passes a fresh `onConnected`
   * arrow on every render, so `beginGrant`'s identity changes constantly and an
   * effect depending on it would mint a new code on each parent re-render while
   * the first code is still on screen.
   */
  const beginGrantRef = useRef<() => Promise<void>>(async () => {})

  /** A cancellable sleep, so an unmount does not leave a timer behind. */
  const wait = useCallback(
    (ms: number) =>
      new Promise<void>((resolve) => {
        timerRef.current = setTimeout(resolve, ms)
      }),
    [],
  )

  const beginGrant = useCallback(async () => {
    setState({ status: 'starting' })
    // Claimed BEFORE the request, not after: closing the dialog during "Meminta
    // kode…" has to abandon this run, and a claim made after the fetch would look
    // fresh to `alive` — letting a closed dialog's flow carry on unattended,
    // which is the exact thing the runId exists to prevent.
    const runId = ++runIdRef.current
    let data: {
      kind?: string
      error?: string
      deviceCode?: string
      userCode?: string
      verificationUri?: string
      expiresInSeconds?: number
      intervalSeconds?: number
    } | null = null
    try {
      const res = await fetch(`${AUTOMATE_TOOLS_API}/${providerId}/${AUTOMATE_TOOLS_CONNECT_API}`, {
        method: 'POST',
      })
      data = await res.json().catch(() => null)
      // Abandoned while the request was in flight — the dialog closed, or a retry
      // superseded this run. Whatever the vendor answered now belongs to nobody,
      // and setting `waiting` here would resurrect a dead code over a closed dialog.
      if (runIdRef.current !== runId) return
      if (!res.ok || data?.kind !== 'ready' || !data.deviceCode || !data.userCode) {
        if (data?.kind === 'credentials_unavailable' || res.status === 503) {
          setState({
            status: 'unavailable',
            message: data?.error ?? 'CREDENTIALS_SECRET belum dikonfigurasi di server',
          })
          return
        }
        setState({ status: 'vendor_error', message: data?.error ?? `Tool menolak permintaan (${res.status})` })
        return
      }
    } catch {
      if (runIdRef.current !== runId) return
      setState({ status: 'vendor_error', message: 'Tidak dapat menghubungi tool' })
      return
    }

    const intervalMs = Math.max(1, data.intervalSeconds ?? 5) * 1000
    const expiresAt = Date.now() + (data.expiresInSeconds ?? 900) * 1000
    setState({
      status: 'waiting',
      userCode: data.userCode,
      verificationUri: data.verificationUri ?? '',
      deviceCode: data.deviceCode,
      intervalMs,
      expiresAt,
    })
    void pollDeviceGrant(runId, data.deviceCode, intervalMs, {
      providerId,
      alive: (id) => runIdRef.current === id,
      wait,
      setState,
      stopPolling,
      onConnected,
      // Read live, so a name typed while the vendor page is open is the one the
      // granting poll sends.
      getAccountName: () => nameRef.current.trim(),
    })
  }, [providerId, wait, stopPolling, onConnected])

  // Keeps the auto-start ref pointing at the current beginGrant. Declared before
  // the effect that calls it, so on mount the ref is assigned first.
  useEffect(() => {
    beginGrantRef.current = beginGrant
  }, [beginGrant])

  /**
   * Request the code the moment the dialog opens. This is the whole point of the
   * one-surface shape: the operator decided to authorise when they pressed the
   * status button on the card, so a second press inside the dialog bought nothing
   * and made the code's reveal read as a new dialog.
   */
  useEffect(() => {
    if (!open) return
    void beginGrantRef.current()
  }, [open])

  // Only the CLOSE path lives here: opening is the card's doing (it sets the
  // `open` prop), and the re-seed that belongs to opening is the effect above.
  // A `if (next) { … }` branch here would look like it ran and never would.
  const handleOpenChange = (next: boolean) => {
    if (!next) {
      stopPolling()
      setState({ status: 'idle' })
    }
    onOpenChange(next)
  }

  /**
   * The name gate, on the click rather than on the dialog.
   *
   * Requesting the code is harmless; APPROVING on the vendor page is what mints
   * the key, and that is the step a nameless tool would be created by. So the
   * block sits on the one control that leaves for the vendor, and the reader is
   * told why with a FieldError instead of finding a dead button (the repo's
   * validation rule — `attempted` flag, not `disabled`).
   */
  const handleAuthorizeClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (nameDraft.trim()) return
    event.preventDefault()
    setNameAttempted(true)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle>Sambungkan {label}</DialogTitle>
        </DialogHeader>

        {/* Everything on one surface, all at once: the name, the code, the link
            and the waiting spinner. Nothing is revealed by a press, so there is
            no second "stage" to read as another dialog.

            The name is the one gate: the vendor page refuses to open until it is
            filled, so the key that comes back can never be stored anonymous.
            Blocking happens on the CLICK, not by disabling the control — the
            repo's validation rule, and the only shape where the reader is told
            why instead of meeting a dead button. */}
        <FieldGroup>
          <Field data-invalid={nameAttempted && !nameDraft.trim() ? true : undefined}>
            <FieldLabel htmlFor={`engine-name-${providerId}`}>Nama akun {label}</FieldLabel>
            <Input
              id={`engine-name-${providerId}`}
              value={nameDraft}
              onChange={(e) => {
                setNameDraft(e.target.value)
                nameRef.current = e.target.value
              }}
              placeholder="mis. LivouGroup Agency"
              autoComplete="off"
              aria-invalid={nameAttempted && !nameDraft.trim()}
            />
            {nameAttempted && !nameDraft.trim() && <FieldError>Nama akun wajib diisi.</FieldError>}
          </Field>
        </FieldGroup>

        {renderBody(state, label, handleAuthorizeClick)}

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)}>
            {state.status === 'granted' ? 'Tutup' : 'Batal'}
          </Button>
          {(state.status === 'expired' || state.status === 'denied' || state.status === 'vendor_error') && (
            <Button onClick={() => void beginGrant()}>Coba lagi</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Each failure gets its own words, because each has a different fix: start again,
 * or wait a minute for the network. Sharing one message would send the operator
 * to the wrong one — the same distinction `unconfigured` vs `engine_error` makes
 * in the engine-account list (ADR-0035).
 */
function renderBody(
  state: ConnectState,
  label: string,
  onAuthorizeClick: (event: MouseEvent<HTMLAnchorElement>) => void,
) {
  if (state.status === 'idle') return null
  if (state.status === 'starting') {
    return (
      <div className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
        <Spinner className="size-4" />
        Meminta kode…
      </div>
    )
  }
  if (state.status === 'waiting') return <WaitingBody state={state} onAuthorizeClick={onAuthorizeClick} />
  if (state.status === 'granted') {
    return (
      <Alert variant="success">
        <AlertTitle>Tersambung</AlertTitle>
        <AlertDescription>
          Kunci {label} sudah disimpan. Periksa koneksinya untuk memastikan akun tertaut.
        </AlertDescription>
      </Alert>
    )
  }
  if (state.status === 'expired') {
    return (
      <Alert variant="warning">
        <AlertTitle>Kode kedaluwarsa</AlertTitle>
        <AlertDescription>Mulai ulang untuk mendapatkan kode baru.</AlertDescription>
      </Alert>
    )
  }
  if (state.status === 'denied') {
    return (
      <Alert variant="destructive">
        <AlertTitle>Otorisasi ditolak</AlertTitle>
        <AlertDescription>{state.message}</AlertDescription>
      </Alert>
    )
  }
  if (state.status === 'unavailable') {
    return (
      <Alert variant="destructive">
        <AlertTitle>Server belum siap</AlertTitle>
        <AlertDescription>{state.message}</AlertDescription>
      </Alert>
    )
  }
  return (
    <Alert variant="destructive">
      <AlertTitle>Tool tidak bisa dihubungi</AlertTitle>
      <AlertDescription>
        {state.message} — ini masalah jaringan, bukan penolakan otorisasi.
      </AlertDescription>
    </Alert>
  )
}

/**
 * The waiting screen: a code to copy and a link to approve it.
 *
 * The link is a plain anchor with `target="_blank"` rather than a scripted
 * `window.open` — a programmatic open that is not synchronous with a click is
 * what popup blockers are built to stop, and an anchor is both simpler and more
 * likely to work.
 */
function WaitingBody({
  state,
  onAuthorizeClick,
}: {
  state: Extract<ConnectState, { status: 'waiting' }>
  /** Refuses the click while the account name is empty. */
  onAuthorizeClick: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  // A client-side expiry, because the vendor only answers when asked and a dialog
  // left open overnight should not sit on "waiting" forever.
  const [expired, setExpired] = useState(false)
  // Same shape as content-edit-panel.tsx: a deadline reached by a timer has no
  // other way to become state, and deriving it during render would restart the
  // countdown every poll.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    const remaining = state.expiresAt - Date.now()
    if (remaining <= 0) {
      setExpired(true)
      return
    }
    const id = setTimeout(() => setExpired(true), remaining)
    return () => clearTimeout(id)
  }, [state.expiresAt])

  if (expired) {
    return (
      <Alert variant="warning">
        <AlertTitle>Kode kedaluwarsa</AlertTitle>
        <AlertDescription>Mulai ulang untuk mendapatkan kode baru.</AlertDescription>
      </Alert>
    )
  }

  return (
    <div className="space-y-3">
      <div>
        <p className="mb-2 text-sm text-muted-foreground">Masukkan kode ini di halaman otorisasi:</p>
        <p className="rounded-md bg-muted px-3 py-2 font-mono text-sm break-all select-all">
          {state.userCode}
        </p>
      </div>
      {state.verificationUri && (
        <Button asChild variant="outline" className="w-full">
          <a
            href={`${state.verificationUri}?code=${encodeURIComponent(state.userCode)}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onAuthorizeClick}
          >
            Buka halaman otorisasi
          </a>
        </Button>
      )}
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner className="size-4" />
        Menunggu persetujuan…
      </div>
    </div>
  )
}