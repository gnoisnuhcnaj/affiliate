import 'server-only'

export class WorkspaceAccessError extends Error {
  constructor(message = 'Akses workspace ditolak') { super(message); this.name = 'WorkspaceAccessError' }
}
export class WorkspaceInputError extends Error {
  constructor(message: string) { super(message); this.name = 'WorkspaceInputError' }
}
export class WorkspaceNotFoundError extends Error {
  constructor(message = 'Data tidak ditemukan') { super(message); this.name = 'WorkspaceNotFoundError' }
}
export class WorkspaceConflictError extends Error {
  constructor(message: string) { super(message); this.name = 'WorkspaceConflictError' }
}
export class WorkspaceUnavailableError extends Error {
  constructor() { super('Akses workspace pelanggan belum tersedia; isolasi bisnis belum selesai'); this.name = 'WorkspaceUnavailableError' }
}
