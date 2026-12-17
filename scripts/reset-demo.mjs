import { createDocumentClient } from './aws.mjs'
import { printError, printLine, printTitle } from './console.mjs'
import { buildDemoData, deleteDemoData, putDemoData } from './demo-data.mjs'
import { loadEnvFile } from './env.mjs'

try {
  const environmentConfirmation = process.env.DEMO_RESET_CONFIRM?.trim()
  const env = await loadEnvFile(new URL('./.env', import.meta.url))
  const confirmation = environmentConfirmation || env.DEMO_RESET_CONFIRM
  if (confirmation !== 'YES') {
    throw new Error('Set DEMO_RESET_CONFIRM=YES to delete and reseed deterministic demo records.')
  }

  printTitle('Resetting Blanket Run demo')
  const data = buildDemoData({ env })
  const client = createDocumentClient()
  await deleteDemoData(client, data, env)
  await putDemoData(client, data, env)
  printLine(`Removed and reloaded ${data.locations.length} locations, ${data.bundles.length} bundles, and ${data.requests.length} requests.`, 'green')
  printLine('Only demo records and deliveries referencing demo or mid-route test fixtures are touched.', 'yellow')
} catch (error) {
  printError(error)
  process.exitCode = 1
}
