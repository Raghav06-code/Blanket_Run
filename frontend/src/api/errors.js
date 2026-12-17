export const SESSION_EXPIRED_EVENT = 'blanket-run:session-expired'

export class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}
