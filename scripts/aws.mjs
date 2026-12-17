import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb'

export function requiredEnv(name) {
  const value = process.env[name]
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Set ${name} in the environment before running this script.`)
  }
  return value.trim()
}

export function createDocumentClient() {
  const region = process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION
  if (!region) throw new Error('Set AWS_REGION or AWS_DEFAULT_REGION in the environment.')

  return DynamoDBDocumentClient.from(new DynamoDBClient({ region }), {
    marshallOptions: { removeUndefinedValues: true },
  })
}
