import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createPasswordAuthCommand } from './cognito-auth.mjs'
import { loadEnvFile } from './env.mjs'
import { createRaceRequestTasks, requestCount } from './race-requests.mjs'

test('race auth uses normalized .env values over shell values without changing them', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'blanket-run-env-'))
  const filePath = join(directory, '.env')
  const content = [
    'COGNITO_APP_CLIENT_ID = \'  client-id  \' ',
    'VOLUNTEER_1_USERNAME = "  volunteer@example.test  " ',
    'VOLUNTEER_1_PASSWORD = "  fake=pass#  " ',
  ].join('\r\n')

  try {
    await writeFile(filePath, content, 'utf8')
    const target = {
      COGNITO_APP_CLIENT_ID: 'shell-client',
      VOLUNTEER_1_USERNAME: 'shell-user',
      VOLUNTEER_1_PASSWORD: 'shell-password',
    }
    const fileEnv = await loadEnvFile(filePath, target)

    assert.equal(fileEnv.COGNITO_APP_CLIENT_ID, 'client-id')
    assert.equal(fileEnv.VOLUNTEER_1_USERNAME, 'volunteer@example.test')
    assert.equal(fileEnv.VOLUNTEER_1_PASSWORD, 'fake=pass#')
    assert.deepEqual(target, fileEnv)

    const command = createPasswordAuthCommand({
      clientId: fileEnv.COGNITO_APP_CLIENT_ID,
      username: fileEnv.VOLUNTEER_1_USERNAME,
      password: fileEnv.VOLUNTEER_1_PASSWORD,
    })
    assert.deepEqual(command.input, {
      AuthFlow: 'USER_PASSWORD_AUTH',
      ClientId: 'client-id',
      AuthParameters: {
        USERNAME: 'volunteer@example.test',
        PASSWORD: 'fake=pass#',
      },
    })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('race request batch launches twenty concurrent claims with one success and nineteen conflicts', async () => {
  let started = 0
  let active = 0
  let maxActive = 0
  const results = await Promise.all(createRaceRequestTasks(async (index) => {
    started += 1
    active += 1
    maxActive = Math.max(maxActive, active)
    await Promise.resolve()
    active -= 1
    return { status: index === 0 ? 201 : 409 }
  }))

  const successes = results.filter((result) => result.status === 201)
  const conflicts = results.filter((result) => result.status === 409)
  const unexpected = results.filter((result) => result.status !== 201 && result.status !== 409)

  assert.equal(requestCount, 20)
  assert.equal(started, 20)
  assert.equal(maxActive, 20)
  assert.equal(successes.length, 1)
  assert.equal(conflicts.length, 19)
  assert.equal(unexpected.length, 0)
})
