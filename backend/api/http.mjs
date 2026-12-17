export class HttpError extends Error {
  constructor(statusCode, message) {
    super(message)
    this.name = 'HttpError'
    this.statusCode = statusCode
  }
}

export function jsonResponse(statusCode, body, headers = {}) {
  return {
    statusCode,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      ...headers,
    },
    body: JSON.stringify(body),
  }
}

export function errorResponse(error) {
  if (error instanceof HttpError) {
    return jsonResponse(error.statusCode, { message: error.message })
  }

  return jsonResponse(500, { message: 'Internal server error.' })
}

export function parseJsonBody(event) {
  if (typeof event.body !== 'string' || event.body.length === 0) {
    throw new HttpError(400, 'A JSON request body is required.')
  }

  let parsed
  try {
    const body = event.isBase64Encoded
      ? Buffer.from(event.body, 'base64').toString('utf8')
      : event.body
    parsed = JSON.parse(body)
  } catch {
    throw new HttpError(400, 'Request body must be valid JSON.')
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'Request body must be a JSON object.')
  }

  return parsed
}
