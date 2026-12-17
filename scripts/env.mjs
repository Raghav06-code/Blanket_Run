import { readFile } from 'node:fs/promises'

export async function loadEnvFile(filePath, target = process.env) {
  const contents = await readFile(filePath, 'utf8')
  const lines = contents.split('\n')
  const fileValues = new Map()

  for (const [index, rawLine] of lines.entries()) {
    const line = rawLine.replace(/\r/g, '').trim()
    if (line === '' || line.startsWith('#')) continue

    const separator = line.indexOf('=')
    if (separator <= 0) {
      throw new Error(`Invalid .env entry on line ${index + 1}.`)
    }

    const key = line.slice(0, separator).trim()
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      throw new Error(`Invalid .env variable name on line ${index + 1}.`)
    }

    let value = line.slice(separator + 1).trim()
    const quote = value[0]
    if (quote === '"' || quote === "'") {
      if (value.length < 2 || value[value.length - 1] !== quote) {
        throw new Error(`Unclosed quoted value in .env on line ${index + 1}.`)
      }
      value = value.slice(1, -1).trim()
    }

    target[key] = value
    fileValues.set(key, value)
  }
  return Object.fromEntries(fileValues)
}

export function requiredFileEnv(name, env = process.env) {
  const value = env[name]
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Set ${name} in scripts/.env before running this script.`)
  }
  return value
}
