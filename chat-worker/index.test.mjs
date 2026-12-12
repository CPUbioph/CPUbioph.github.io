import assert from 'node:assert/strict'
import test from 'node:test'
import worker from './index.mjs'

const origin = 'https://cpubioph.github.io'
const allow = { limit: async () => ({ success: true }) }
const env = {
  SITE_ORIGIN: origin,
  FASTGPT_API_BASE: 'https://cloud.fastgpt.cn/api',
  FASTGPT_API_KEY: 'fastgpt-fixture-app-key',
  TURNSTILE_SECRET_KEY: 'fixture-turnstile-secret',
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

function sseResponse(frames, chunkSize = 17) {
  const bytes = new TextEncoder().encode(frames.join(''))
  return new Response(new ReadableStream({
    start(controller) {
      for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        controller.enqueue(bytes.subarray(offset, offset + chunkSize))
      }
      controller.close()
    },
  }), { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } })
}

const input = { messages: [{ role: 'user', text: '物理化学资料在哪里？' }] }

test('checks origin, config, visit validation, signed session, and request rate', async (t) => {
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

  assert.equal((await worker.fetch(post('/chat', input), { ...env, FASTGPT_API_KEY: '' })).status, 503)
  assert.equal((await worker.fetch(post('/chat', input), { ...env, FASTGPT_API_BASE: 'http://insecure.test' })).status, 503)

  assert.equal((await worker.fetch(post('/chat', input), env)).status, 401)
  assert.equal((await worker.fetch(post('/chat', input, 'fake.' + 'x'.repeat(43)), env)).status, 401)
  assert.equal(fetch.mock.callCount(), 0)

  assert.equal((await worker.fetch(post('/session', { challenge: 'fake' }), env)).status, 403)
  assert.equal((await worker.fetch(post('/session', { challenge: 'fake' }), {
    ...env, NETWORK_RATE: { limit: async () => ({ success: false }) },
  })).status, 429)
  assert.equal(fetch.mock.callCount(), 1)
})

test('streams only FastGPT answer text, forwards sanitized messages, and isolates visits', async (t) => {
  const frames = [
    'event: flowNodeStatus\r\ndata: {"status":"running","name":"知识库搜索"}\r\n\r\n',
    'data: {"choices":[{"index":0,"delta":{"role":"assistant","reasoning_content":"INTERNAL"}}]}\r\n\r\n',
    'data: {"choices":[{"index":0,"delta":{"content":"物理化学"}}]}\r\n\r\n',
    'event: answer\r\ndata: {"choices":[{"index":0,"delta":{"content":"资料见课程页"},"finish_reason":"stop"}]}\r\n\r\n',
    'data: [DONE]\r\n\r\n',
  ]
  const seenPayloads = []

  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const body = JSON.parse(options.body)
    if (url.includes('siteverify')) {
      assert.equal(body.secret, env.TURNSTILE_SECRET_KEY)
      return Response.json({ success: true, hostname: new URL(origin).hostname, action: 'learn_chat' })
    }
    assert.equal(url, 'https://cloud.fastgpt.cn/api/v1/chat/completions')
    assert.equal(options.headers.Authorization, `Bearer ${env.FASTGPT_API_KEY}`)
    seenPayloads.push(body)
    return sseResponse(frames)
  })

  const firstSession = await (await worker.fetch(post('/session', { challenge: 'first' }), env)).json()
  const secondSession = await (await worker.fetch(post('/session', { challenge: 'second' }), env)).json()
  assert.notEqual(firstSession.session, secondSession.session)

  const multiTurn = {
    messages: [
      { role: 'user', text: '物理化学资料在哪里？' },
      { role: 'assistant', text: '物理化学资料见课程页' },
      { role: 'user', text: '有实验报告吗？' },
    ],
    chatId: 'client-injected-chat-id',
    appId: 'other-app',
  }

  for (const ticket of [firstSession.session, secondSession.session]) {
    const response = await worker.fetch(post('/chat', multiTurn, ticket), env)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
    const events = (await response.text()).trim().split('\n').map((line) => JSON.parse(line))
    assert.deepEqual(events, [
      { text: '物理化学' },
      { text: '资料见课程页' },
      { done: true },
    ])
  }

  assert.equal(seenPayloads.length, 2)
  assert.deepEqual(seenPayloads[0], {
    stream: true,
    detail: false,
    messages: [
      { role: 'user', content: '物理化学资料在哪里？' },
      { role: 'assistant', content: '物理化学资料见课程页' },
      { role: 'user', content: '有实验报告吗？' },
    ],
  })
})

test('handles upstream stream errors, empty answers, and truncated streams safely', async (t) => {
  const cases = [
    {
      name: 'empty [DONE]',
      frames: ['data: [DONE]\n\n'],
      expected: [{ error: 'empty_answer' }],
    },
    {
      name: 'error event',
      frames: [
        'data: {"choices":[{"delta":{"content":"部分"}}]}\n\n',
        'event: error\ndata: {"message":"quota exceeded"}\n\n',
      ],
      expected: [{ text: '部分' }, { error: 'chat_interrupted' }],
    },
    {
      name: 'truncated stream without DONE or finish_reason',
      frames: ['data: {"choices":[{"delta":{"content":"未完"}}]}\n\n'],
      expected: [{ text: '未完' }, { error: 'chat_interrupted' }],
    },
    {
      name: 'clean finish_reason stop before EOF',
      frames: ['data: {"choices":[{"delta":{"content":"完整回答"},"finish_reason":"stop"}]}\n\n'],
      expected: [{ text: '完整回答' }, { done: true }],
    },
  ]

  let index = 0
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.includes('siteverify')) {
      return Response.json({ success: true, hostname: new URL(origin).hostname, action: 'learn_chat' })
    }
    return sseResponse(cases[index++].frames, 13)
  })

  const { session } = await (await worker.fetch(post('/session', { challenge: 'ok' }), env)).json()
  for (const item of cases) {
    const response = await worker.fetch(post('/chat', input, session), env)
    assert.equal(response.status, 200, item.name)
    const events = (await response.text()).trim().split('\n').map((line) => JSON.parse(line))
    assert.deepEqual(events, item.expected, item.name)
  }
})
