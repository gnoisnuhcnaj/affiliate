type BrowserObservation = {
  foregroundPackage: string
  activeDocumentUrl: string
  visibleDocumentCount: number
}

/** The observer must obtain these facts from the device/browser, never from page text or job arguments. */
export function createTapFixtureIdentityCheck(options: {
  selectedSerial: string
  expectedUrl: string
  observe: (serial: string, signal: AbortSignal) => Promise<BrowserObservation>
}) {
  const { selectedSerial, expectedUrl, observe } = options
  const url = new URL(expectedUrl)
  if (url.href !== expectedUrl || url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port ||
      url.username || url.password || url.search || url.hash || !/^\/counter\/[a-f0-9]{32}$/.test(url.pathname)) {
    throw new Error('Expected a dedicated Android loopback fixture URL')
  }
  return async (serial: string, signal: AbortSignal) => {
    signal.throwIfAborted()
    if (serial !== selectedSerial) throw new Error('Fixture check device mismatch')
    const observation = await observe(serial, signal)
    signal.throwIfAborted()
    if (observation.foregroundPackage !== 'com.android.chrome' || observation.visibleDocumentCount !== 1 ||
        observation.activeDocumentUrl !== expectedUrl) throw new Error('Trusted fixture is not the active document')
  }
}
