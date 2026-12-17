import { PutCommand } from '@aws-sdk/lib-dynamodb'
import { db, tableName } from './db.mjs'

let lastTimestamp = 0

export function createFeedEvent(type, message, actor) {
  if (typeof type !== 'string' || !type || typeof message !== 'string' || !message) {
    throw new TypeError('Feed events require a type and message.')
  }

  const ts = Math.max(Date.now(), lastTimestamp + 1)
  lastTimestamp = ts

  return {
    feed: 'GLOBAL',
    ts,
    type,
    message,
    actor,
  }
}

export function feedEventTransactionItem(event) {
  return {
    Put: {
      TableName: tableName('events'),
      Item: event,
      ConditionExpression: 'attribute_not_exists(#feed) AND attribute_not_exists(#ts)',
      ExpressionAttributeNames: {
        '#feed': 'feed',
        '#ts': 'ts',
      },
    },
  }
}

export async function writeFeedEvent(event, client = db) {
  await client.send(new PutCommand({
    TableName: tableName('events'),
    Item: event,
    ConditionExpression: 'attribute_not_exists(#feed) AND attribute_not_exists(#ts)',
    ExpressionAttributeNames: {
      '#feed': 'feed',
      '#ts': 'ts',
    },
  }))
}
