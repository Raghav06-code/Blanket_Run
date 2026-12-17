import { GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb'
import { hasRole, requireRole } from './auth.mjs'
import { db, tableName } from './db.mjs'
import { createFeedEvent, writeFeedEvent } from './feed-event.mjs'
import { HttpError, parseJsonBody } from './http.mjs'

const itemTypes = ['BLANKET', 'JACKET']
const urgencyLevels = [1, 2, 3]

function invalid(message) {
  throw new HttpError(400, message)
}

function validId(value) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new HttpError(400, 'Request ID is required.')
  }
  return value.trim()
}

function validateInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    invalid('Request body must be a JSON object.')
  }
  if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 1) {
    invalid('expectedVersion must be a positive integer.')
  }
  if (input.qtyNeeded !== undefined
    && (!Number.isSafeInteger(input.qtyNeeded) || input.qtyNeeded <= 0)) {
    invalid('qtyNeeded must be a positive integer.')
  }
  if (input.itemType !== undefined && !itemTypes.includes(input.itemType)) {
    invalid('itemType must be BLANKET or JACKET.')
  }
  if (input.urgency !== undefined && !urgencyLevels.includes(input.urgency)) {
    invalid('urgency must be 1, 2, or 3.')
  }
  if (input.note !== undefined && (typeof input.note !== 'string' || input.note.length > 500)) {
    invalid('note must be a string of 500 characters or fewer.')
  }
  if (input.status !== undefined && input.status !== 'CANCELLED') {
    invalid('Only cancellation is supported for request status updates.')
  }
}

export function createRequestPatchHandler({
  client = db,
  feedWriter = writeFeedEvent,
  now = Date.now,
} = {}) {
  return async function patchRequest(event, pathId) {
    const claims = requireRole(event, ['shelters', 'admins'])
    const requestId = validId(pathId)
    const input = parseJsonBody(event)
    validateInput(input)

    const result = await client.send(new GetCommand({
      TableName: tableName('requests'),
      Key: { requestId },
      ConsistentRead: true,
    }))
    const request = result.Item
    if (!request) throw new HttpError(404, 'Request not found.')
    if (!hasRole(claims, 'admins') && claims['custom:locationId'] !== request.shelterId) {
      throw new HttpError(403, 'You can only edit requests for your assigned shelter.')
    }
    if (request.version !== input.expectedVersion) {
      throw new HttpError(409, 'This request changed. Refresh and try again.')
    }
    if (request.status !== 'OPEN') {
      throw new HttpError(409, 'Only open requests can be edited.')
    }

    const nextQtyNeeded = input.qtyNeeded ?? request.qtyNeeded
    const delta = nextQtyNeeded - request.qtyNeeded
    if (!Number.isSafeInteger(delta) || request.qtyOpen + delta < 0) {
      throw new HttpError(409, 'Quantity cannot be lower than stock already reserved or delivered.')
    }

    const timestamp = now()
    const names = {
      '#status': 'status',
      '#qtyNeeded': 'qtyNeeded',
      '#qtyOpen': 'qtyOpen',
      '#version': 'version',
    }
    const values = {
      ':expectedVersion': input.expectedVersion,
      ':open': 'OPEN',
      ':qtyNeeded': nextQtyNeeded,
      ':delta': delta,
      ':updatedAt': timestamp,
      ':one': 1,
    }
    const updates = [
      '#qtyNeeded = :qtyNeeded',
      '#qtyOpen = #qtyOpen + :delta',
      'updatedAt = :updatedAt',
    ]

    if (input.itemType !== undefined) {
      names['#itemType'] = 'itemType'
      values[':itemType'] = input.itemType
      updates.push('#itemType = :itemType')
    }
    if (input.urgency !== undefined) {
      names['#urgency'] = 'urgency'
      values[':urgency'] = input.urgency
      updates.push('#urgency = :urgency')
    }
    if (input.note !== undefined) {
      names['#note'] = 'note'
      values[':note'] = input.note.trim()
      updates.push('#note = :note')
    }
    if (input.status === 'CANCELLED') {
      values[':cancelled'] = 'CANCELLED'
      updates.push('#status = :cancelled')
    }

    let updatedRequest
    try {
      const update = await client.send(new UpdateCommand({
        TableName: tableName('requests'),
        Key: { requestId },
        UpdateExpression: `SET ${updates.join(', ')} ADD #version :one`,
        ConditionExpression: '#version = :expectedVersion AND #status = :open',
        ExpressionAttributeNames: names,
        ExpressionAttributeValues: values,
        ReturnValues: 'ALL_NEW',
      }))
      updatedRequest = update.Attributes
    } catch (error) {
      if (error?.name === 'ConditionalCheckFailedException') {
        throw new HttpError(409, 'This request changed. Refresh and try again.')
      }
      throw error
    }

    await feedWriter(createFeedEvent(
      input.status === 'CANCELLED' ? 'REQUEST_CANCELLED' : 'REQUEST_UPDATED',
      input.status === 'CANCELLED' ? 'A shelter cancelled a request.' : 'A shelter updated a request.',
      'Shelter',
    ))

    return updatedRequest
  }
}

export const patchRequest = createRequestPatchHandler()
