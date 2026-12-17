import { createDocumentClient } from './aws.mjs'
import { printError, printLine, printTitle } from './console.mjs'
import { buildDemoData, putDemoData } from './demo-data.mjs'
import { loadEnvFile } from './env.mjs'

try {
  printTitle('Seeding Blanket Run demo')
  const env = await loadEnvFile(new URL('./.env', import.meta.url))
  const data = buildDemoData({ env })
  await putDemoData(createDocumentClient(), data, env)
  printLine(`Loaded ${data.locations.length} locations, ${data.bundles.length} bundles, and ${data.requests.length} requests.`, 'green')
  printLine('Tight case: one 10-blanket bundle; two shelters each need exactly 10.', 'yellow')
} catch (error) {
  printError(error)
  process.exitCode = 1
}
