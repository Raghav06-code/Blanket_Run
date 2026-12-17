import { Amplify } from 'aws-amplify'

const env = import.meta.env

export const isMockMode = env.VITE_USE_MOCK === 'true'

const userPoolId = env.VITE_USER_POOL_ID?.trim()
const userPoolClientId = env.VITE_USER_POOL_CLIENT_ID?.trim()
const region = env.VITE_REGION?.trim()

function getConfigurationError() {
  const missing = [
    ['VITE_USER_POOL_ID', userPoolId],
    ['VITE_USER_POOL_CLIENT_ID', userPoolClientId],
    ['VITE_REGION', region],
  ]
    .filter(([, value]) => !value)
    .map(([name]) => name)

  if (missing.length) return `Configure ${missing.join(', ')} in frontend/.env.local.`
  if (!userPoolId.startsWith(`${region}_`)) {
    return 'VITE_REGION must match the region prefix in VITE_USER_POOL_ID.'
  }
  return null
}

export const authConfigurationError = isMockMode ? null : getConfigurationError()

if (!isMockMode && !authConfigurationError) {
  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId,
        userPoolClientId,
        loginWith: { email: true },
      },
    },
  })
}
