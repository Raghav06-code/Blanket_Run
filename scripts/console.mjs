const colors = {
  blue: '\u001b[34m',
  cyan: '\u001b[36m',
  green: '\u001b[32m',
  red: '\u001b[31m',
  yellow: '\u001b[33m',
  reset: '\u001b[0m',
}

const colorEnabled = Boolean(process.stdout.isTTY && !process.env.NO_COLOR)

export function printLine(message, color = 'cyan') {
  const prefix = colorEnabled ? colors[color] ?? '' : ''
  const suffix = colorEnabled && prefix ? colors.reset : ''
  console.log(`${prefix}${message}${suffix}`)
}

export function printTitle(title) {
  printLine(`\n=== ${title} ===`, 'blue')
}

export function printError(error) {
  const message = error instanceof Error ? error.message : String(error)
  printLine(`Error: ${message}`, 'red')
}
