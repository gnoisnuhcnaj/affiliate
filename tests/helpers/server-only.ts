// Vitest runs server modules outside Next's react-server export condition.
// The production build retains the real server-only guard; client-boundary tests
// separately reject server modules reachable from browser entrypoints.
export {}
