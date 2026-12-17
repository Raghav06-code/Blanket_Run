import { InitiateAuthCommand } from '@aws-sdk/client-cognito-identity-provider'

export function createPasswordAuthCommand({ clientId, username, password }) {
  return new InitiateAuthCommand({
    AuthFlow: 'USER_PASSWORD_AUTH',
    ClientId: clientId,
    AuthParameters: { USERNAME: username, PASSWORD: password },
  })
}
