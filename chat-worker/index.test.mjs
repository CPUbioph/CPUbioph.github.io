import assert from 'node:assert/strict'
import { generateKeyPairSync, verify } from 'node:crypto'
import test from 'node:test'
import worker from './index.mjs'

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
})
const origin = 'https://cpubioph.github.io'
const allow = { limit: async () => ({ success: true }) }
const env = {
  SITE_ORIGIN: origin,
  TURNSTILE_SECRET_KEY: 'fixture-turnstile-secret',
  COZE_CLIENT_ID: 'fixture-app',
  COZE_PUBLIC_KEY_ID: 'fixture-kid',
  COZE_PRIVATE_KEY: privateKey,
  COZE_BOT_ID: '1234',
  CHAT_SESSION_SECRET: 'fixture-session-secret-more-than-32-characters',
  NETWORK_RATE: allow,
  SESSION_RATE: allow,
}

function post(path, body, ticket = '', requestOrigin = origin) {
  return new Request('https://chat.example.test' + path, {
    method: 'POST',
    headers: {
      Origin: requestOrigin,
      'Content-Type': 'application/json',
      ...(ticket && { Authorization: 'Bearer ' + ticket }),
    },
    body: JSON.stringify(body),
  })
}

const input = { messages: [{ role: 'user', text: '物理化学资料在哪里？' }] }

test('checks origin, visit validation, signed session, and request rate', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({
    success: true, hostname: 'another-site.test', action: 'learn_chat',
  }))
  const preflight = await worker.fetch(new Request('https://chat.example.test/chat', {
    method: 'OPTIONS', headers: { Origin: origin },
  }), env)
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin)
  const denied = await worker.fetch(post('/chat', input, '', 'https://another-site.test'), env)
  assert.equal(denied.status, 403)
  assert.equal(denied.headers.get('Access-Control-Allow-Origin'), null)
  assert.equal((await worker.fetch(post('/chat', input), env)).status, 401)
  assert.equal((await worker.fetch(post('/chat', input, 'fake.' + 'x'.repeat(43)), env)).status, 401)
  assert.equal(fetch.mock.callCount(), 0)
  assert.equal((await worker.fetch(post('/session', { challenge: 'fake' }), env)).status, 403)
  assert.equal((await worker.fetch(post('/session', { challenge: 'fake' }), {
    ...env, NETWORK_RATE: { limit: async () => ({ success: false }) },
  })).status, 429)
  assert.equal(fetch.mock.callCount(), 1)
})

test('streams only answer text, calls only the configured bot, and isolates visits', async (t) => {
  const claims = []
  const token = 'fixture-upstream-token'
  const reply = { id: '1', role: 'assistant', type: 'answer', content_type: 'text' }
  const frames = [
    ['conversation.message.completed', { ...reply, type: 'knowledge', content: 'INTERNAL' }],
    ['conversation.message.delta', { ...reply, content: '课程' }],
    ['conversation.message.delta', { ...reply, content: '资料' }],
    ['conversation.message.completed', { ...reply, content: '课程资料' }],
    ['conversation.chat.completed', { status: 'completed' }],
  ]
  const bytes = new TextEncoder().encode(frames.map(([name, body]) =>
    `event: ${name}\r\ndata: ${JSON.stringify(body)}\r\n\r\n`,
  ).join(''))
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const body = JSON.parse(options.body)
    if (url.includes('siteverify')) {
      assert.equal(body.secret, env.TURNSTILE_SECRET_KEY)
      return Response.json({ success: true, hostname: new URL(origin).hostname, action: 'learn_chat' })
    }
    const authorization = options.headers.Authorization.slice(7)
    if (url.endsWith('/oauth2/token')) {
      const [header, payload, signature] = authorization.split('.')
      assert.equal(JSON.parse(Buffer.from(header, 'base64url')).kid, env.COZE_PUBLIC_KEY_ID)
      assert.ok(verify('RSA-SHA256', Buffer.from(`${header}.${payload}`), publicKey, Buffer.from(signature, 'base64url')))
      claims.push(JSON.parse(Buffer.from(payload, 'base64url')))
      assert.equal(body.duration_seconds, 900)
      return Response.json({ access_token: token })
    }
    assert.equal(url, 'https://api.coze.cn/v3/chat')
    assert.equal(authorization, token)
    assert.equal(body.bot_id, env.COZE_BOT_ID)
    assert.equal(body.user_id, claims.at(-1).session_name)
    assert.equal(body.auto_save_history, false)
    assert.deepEqual(body.additional_messages[0], {
      role: 'user', type: 'question', content_type: 'text', content: input.messages[0].text,
    })
    return new Response(new ReadableStream({
      start(controller) {
        for (let offset = 0; offset < bytes.length; offset += 17) {
          controller.enqueue(bytes.subarray(offset, offset + 17))
        }
        controller.close()
      },
    }), { headers: { 'Content-Type': 'text/event-stream' } })
  })

  for (const visit of ['first', 'second']) {
    const start = await worker.fetch(post('/session', { challenge: visit }), env)
    assert.equal(start.status, 200)
    const { session } = await start.json()
    const response = await worker.fetch(post('/chat', { ...input, bot_id: 'other-bot' }, session), env)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
    const events = (await response.text()).trim().split('\n').map((line) => JSON.parse(line))
    assert.deepEqual(events, [{ text: '课程' }, { text: '资料' }, { done: true }])
  }
  assert.notEqual(claims[0].session_name, claims[1].session_name)
  assert.notEqual(claims[0].jti, claims[1].jti)
})
