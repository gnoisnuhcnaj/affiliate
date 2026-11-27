import { withInternalInventoryMachine } from '@/lib/agent-auth/internal-inventory-machine'

/** Connector credentials/pairing only; inventory mode rejects job/control actions. */
export async function POST(request: Request) {
  return withInternalInventoryMachine(request)
}
