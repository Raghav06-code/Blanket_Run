import { CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider'
import { createPasswordAuthCommand } from './cognito-auth.mjs'
import { printError, printLine, printTitle } from './console.mjs'
import { loadEnvFile, requiredFileEnv } from './env.mjs'
import { createRaceRequestTasks, requestCount } from './race-requests.mjs'
const maxResponseBodyLength = 1500
const authorizationHeader = 'Authorization'

function apiBaseUrl(env) {
  const value = requiredFileEnv('API_URL', env).replace(/\/+$/, '')
  const url = new URL(value)
  const isLocalHost = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocalHost)) {
    throw new Error('API_URL must use HTTPS, except for a localhost test API.')
  }
  return value
}

async function signIn(client, username, password, clientId) {
  const result = await client.send(createPasswordAuthCommand({ clientId, username, password }))
  const idToken = result.AuthenticationResult?.IdToken
  if (!idToken) {
    throw new Error('Cognito did not return an ID token; check the user status and auth flow.')
  }
  return idToken
}

function readableResponseBody(body, tokens) {
  let text = body
  for (const token of tokens) {
    text = text.replaceAll(token, '[REDACTED TOKEN]')
  }
  text = text.trim().replace(/\s+/g, ' ')
  return text.length > maxResponseBodyLength
    ? `${text.slice(0, maxResponseBodyLength)}... [truncated]`
    : text || '(empty)'
}

try {
  printTitle('Blanket Run claim race test')
  const fileEnv = await loadEnvFile(new URL('./.env', import.meta.url))
  printLine('Loaded scripts/.env; its values override existing shell variables.', 'cyan')
  if (requiredFileEnv('RACE_TEST_CONFIRM', fileEnv) !== 'I_OWN_THIS_API') {
    throw new Error(`Set RACE_TEST_CONFIRM=I_OWN_THIS_API to run ${requestCount} concurrent claims against the configured API.`)
  }

  const endpoint = `${apiBaseUrl(fileEnv)}/deliveries`
  const region = fileEnv.AWS_REGION || fileEnv.AWS_DEFAULT_REGION
  if (!region) throw new Error('Set AWS_REGION or AWS_DEFAULT_REGION in scripts/.env.')
  const clientId = requiredFileEnv('COGNITO_APP_CLIENT_ID', fileEnv)
  const firstUsername = requiredFileEnv('VOLUNTEER_1_USERNAME', fileEnv)
  const firstPassword = requiredFileEnv('VOLUNTEER_1_PASSWORD', fileEnv)
  const secondUsername = requiredFileEnv('VOLUNTEER_2_USERNAME', fileEnv)
  const secondPassword = requiredFileEnv('VOLUNTEER_2_PASSWORD', fileEnv)
  printLine('Cognito request: InitiateAuth with USER_PASSWORD_AUTH.', 'yellow')
  printLine(`COGNITO_APP_CLIENT_ID length: ${clientId.length}`, 'cyan')
  printLine(`VOLUNTEER_1_USERNAME length: ${firstUsername.length}`, 'cyan')
  printLine(`VOLUNTEER_2_USERNAME length: ${secondUsername.length}`, 'cyan')
  printLine(`VOLUNTEER_1_PASSWORD length: ${firstPassword.length}`, 'cyan')
  printLine(`VOLUNTEER_2_PASSWORD length: ${secondPassword.length}`, 'cyan')
  const cognito = new CognitoIdentityProviderClient({ region })
  const [firstIdToken, secondIdToken] = await Promise.all([
    signIn(cognito, firstUsername, firstPassword, clientId),
    signIn(cognito, secondUsername, secondPassword, clientId),
  ])
  printLine('Token type: Cognito ID token (AuthenticationResult.IdToken).', 'cyan')
  printLine(`Authorization header name: ${authorizationHeader}`, 'cyan')
  printLine(`API host: ${new URL(endpoint).host}`, 'cyan')
  const body = JSON.stringify({
    bundleId: requiredFileEnv('RACE_BUNDLE_ID', fileEnv),
    requestId: requiredFileEnv('RACE_REQUEST_ID', fileEnv),
  })

  printLine(`Two volunteers signed in. Sending ${requestCount} simultaneous claim requests.`, 'yellow')
  const results = await Promise.all(createRaceRequestTasks(async (index) => {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          [authorizationHeader]: `Bearer ${index % 2 === 0 ? firstIdToken : secondIdToken}`,
          'content-type': 'application/json',
        },
        body,
        signal: AbortSignal.timeout(20_000),
      })
      return { status: response.status, body: await response.text() }
    } catch (error) {
      return { status: null, error: error instanceof Error ? error.message : String(error) }
    }
  }))

  const successes = results.filter((result) => result.status === 201).length
  const conflicts = results.filter((result) => result.status === 409).length
  const unexpected = results.filter((result) => result.status !== 201 && result.status !== 409)
  printLine(`HTTP 201 successes: ${successes}`, successes === 1 ? 'green' : 'red')
  printLine(`HTTP 409 conflicts: ${conflicts}`, conflicts === requestCount - 1 ? 'green' : 'yellow')
  if (unexpected.length > 0) {
    printLine(`Unexpected responses: ${unexpected.map((result) => result.status ?? 'network error').join(', ')}`, 'red')
    const responseGroups = new Map()
    for (const result of unexpected) {
      if (result.status === null) continue
      const body = readableResponseBody(result.body ?? '', [firstIdToken, secondIdToken])
      const key = JSON.stringify({ status: result.status, body })
      const group = responseGroups.get(key) ?? { status: result.status, body, count: 0 }
      group.count += 1
      responseGroups.set(key, group)
    }
    for (const { status, body, count } of responseGroups.values()) {
      printLine(`HTTP ${status} response body (${count} occurrence${count === 1 ? '' : 's'}): ${body}`, 'red')
    }
  }

  if (successes !== 1 || conflicts !== requestCount - 1 || unexpected.length > 0) {
    throw new Error(`Race test failed: expected exactly one 201 and ${requestCount - 1} 409 responses.`)
  }
  printLine('Race test passed: exactly one volunteer claimed the bundle.', 'green')
} catch (error) {
  printError(error)
  process.exitCode = 1
}
