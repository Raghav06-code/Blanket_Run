import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb'

const region = process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION
const client = new DynamoDBClient(region ? { region } : {})

export const db = DynamoDBDocumentClient.from(client, {
  marshallOptions: { removeUndefinedValues: true },
})

const tableEnvironmentVariables = {
  locations: 'LOCATIONS_TABLE',
  bundles: 'BUNDLES_TABLE',
  requests: 'REQUESTS_TABLE',
  deliveries: 'DELIVERIES_TABLE',
  events: 'EVENTS_TABLE',
}

export function tableName(table) {
  const environmentVariable = tableEnvironmentVariables[table]
  if (!environmentVariable) throw new Error(`Unknown table key: ${table}`)

  const name = process.env[environmentVariable]
  if (!name) throw new Error(`Missing required environment variable ${environmentVariable}.`)
  return name
}
