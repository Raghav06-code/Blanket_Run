import { ScanCommand } from '@aws-sdk/lib-dynamodb'
import { pathToFileURL } from 'node:url'
import { createDocumentClient, requiredEnv } from './aws.mjs'
import { printError, printLine, printTitle } from './console.mjs'

const activeStatuses = new Set(['CLAIMED', 'PICKED_UP'])

async function scanAll(client, tableName) {
  const items = []
  let lastEvaluatedKey
  do {
    const result = await client.send(new ScanCommand({
      TableName: tableName,
      ...(lastEvaluatedKey ? { ExclusiveStartKey: lastEvaluatedKey } : {}),
    }))
    items.push(...(result.Items ?? []))
    lastEvaluatedKey = result.LastEvaluatedKey
  } while (lastEvaluatedKey)
  return items
}

export function findStockViolations(requests, deliveries) {
  const requestsById = new Map(requests.map((request) => [request.requestId, request]))
  const activeQtyByRequest = new Map()
  const violations = []

  for (const delivery of deliveries) {
    if (!activeStatuses.has(delivery.status)) continue
    if (!Number.isSafeInteger(delivery.qty) || delivery.qty <= 0) {
      violations.push({
        requestId: delivery.requestId,
        message: `Active delivery ${delivery.deliveryId} has invalid quantity ${String(delivery.qty)}.`,
      })
      continue
    }
    if (!requestsById.has(delivery.requestId)) {
      violations.push({
        requestId: delivery.requestId,
        message: `Active delivery ${delivery.deliveryId} refers to a missing request.`,
      })
      continue
    }
    activeQtyByRequest.set(
      delivery.requestId,
      (activeQtyByRequest.get(delivery.requestId) ?? 0) + delivery.qty,
    )
  }

  for (const request of requests) {
    if (request.status === 'CANCELLED') continue
    const activeQty = activeQtyByRequest.get(request.requestId) ?? 0
    const quantities = [request.qtyNeeded, request.qtyOpen, request.qtyDelivered]
    if (quantities.some((quantity) => !Number.isSafeInteger(quantity) || quantity < 0)) {
      violations.push({
        requestId: request.requestId,
        message: `Request ${request.requestId} has invalid stock quantities: qtyNeeded=${String(request.qtyNeeded)}, qtyOpen=${String(request.qtyOpen)}, qtyDelivered=${String(request.qtyDelivered)}.`,
      })
      continue
    }
    const accountedQty = request.qtyOpen + activeQty + request.qtyDelivered
    if (request.qtyNeeded !== accountedQty) {
      violations.push({
        requestId: request.requestId,
        message: `Request ${request.requestId}: qtyNeeded=${request.qtyNeeded}, qtyOpen=${request.qtyOpen}, activeDeliveries=${activeQty}, qtyDelivered=${request.qtyDelivered}, accounted=${accountedQty}.`,
      })
    }
  }

  return violations
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) {
  try {
    printTitle('Auditing Blanket Run stock')
    const client = createDocumentClient()
    const [requests, deliveries] = await Promise.all([
      scanAll(client, requiredEnv('REQUESTS_TABLE')),
      scanAll(client, requiredEnv('DELIVERIES_TABLE')),
    ])
    const violations = findStockViolations(requests, deliveries)

    if (violations.length === 0) {
      printLine('0 violations', 'green')
    } else {
      printLine(`${violations.length} stock violation${violations.length === 1 ? '' : 's'}:`, 'red')
      for (const violation of violations) printLine(`- ${violation.message}`, 'red')
      process.exitCode = 1
    }
  } catch (error) {
    printError(error)
    process.exitCode = 1
  }
}
