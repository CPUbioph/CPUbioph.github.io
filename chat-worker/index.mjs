import { Buffer } from 'node:buffer'
import { createHmac, randomBytes, randomUUID, sign, timingSafeEqual } from 'node:crypto'

const verifyUrl = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
const cozeApi = 'https://api.coze.cn'
const sessionLifetime = 2 * 60 * 60

class RequestError extends Error {
  constructor(status, code) {
    super(code)
    this.status = status
  }
}

const unixTime = () => Math.floor(Date.now() / 1000)
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')

function issueSession(secret) {
  const payload = encode({ id: randomUUID(), expiresAt: unixTime() + sessionLifetime })
  const signature = createHmac('sha256', secret).update(payload).digest('base64url')
  return `${payload}.${signature}`
}

function sessionId(authorization, secret) {
  const match = /^Bearer ([\w-]{1,160})\.([\w-]{43})$/.exec(authorization ?? '')
  if (!match) throw new RequestError(401, 'session_required')
  const [, payload, signature] = match
  const expected = createHmac('sha256', secret).update(payload).digest('base64url')
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
    throw new RequestError(401, 'session_required')
  }
  const { id, expiresAt } = JSON.parse(Buffer.from(payload, 'base64url').toString())
  if (expiresAt <= unixTime()) throw new RequestError(401, 'session_required')
  return id
}

async function jsonBody(request, maxBytes) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) {
    throw new RequestError(415, 'json_required')
  }
  const reader = request.body?.getReader()
  if (!reader) throw new RequestError(400, 'invalid_json')
  const decoder = new TextDecoder()
  let size = 0
  let data = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) {
      await reader.cancel()
      throw new RequestError(413, 'request_too_large')
    }
    data += decoder.decode(value, { stream: true })
  }
  try {
    return JSON.parse(data + decoder.decode())
  } catch {
    throw new RequestError(400, 'invalid_json')
  }
}

async function postJson(url, body, authorization, timeout = 12000) {
  const headers = { 'Content-Type': 'application/json' }
  if (authorization) headers.Authorization = `Bearer ${authorization}`
  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(timeout),
  })
  if (!response.ok) throw new RequestError(502, 'upstream_unavailable')
  return response
}

async function validateChallenge(request, env) {
  const challenge = (await jsonBody(request, 4096))?.challenge
  if (typeof challenge !== 'string' || !challenge || challenge.length > 2048) {
    throw new RequestError(400, 'invalid_challenge')
  }
  const response = await postJson(verifyUrl, {
    secret: env.TURNSTILE_SECRET_KEY,
    response: challenge,
  })
  const result = await response.json()
  if (!result.success || result.action !== 'learn_chat' ||
      result.hostname !== new URL(env.SITE_ORIGIN).hostname) {
    throw new RequestError(403, 'invalid_challenge')
  }
}

function readMessages(body) {
  const messages = body?.messages
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > 9 ||
      messages.at(-1)?.role !== 'user') {
    throw new RequestError(400, 'invalid_messages')
  }
  let characters = 0
  return messages.map((message, index) => {
    const role = index % 2 === 0 ? 'user' : 'assistant'
    const content = typeof message?.text === 'string' ? message.text.trim() : ''
    characters += content.length
    if (message?.role !== role || !content || characters > 16000 ||
        content.length > (role === 'user' ? 1500 : 6000)) {
      throw new RequestError(400, 'invalid_messages')
    }
    return {
      role, content, content_type: 'text',
      type: role === 'user' ? 'question' : 'answer',
    }
  })
}

async function cozeAccessToken(env, id) {
  const now = unixTime()
  const header = encode({ alg: 'RS256', typ: 'JWT', kid: env.COZE_PUBLIC_KEY_ID })
  const claims = encode({
    iss: env.COZE_CLIENT_ID,
    aud: 'api.coze.cn',
    iat: now - 5,
    exp: now + 120,
    jti: randomBytes(36).toString('hex'),
    session_name: id,
  })
  const unsigned = `${header}.${claims}`
  const signature = sign('RSA-SHA256', Buffer.from(unsigned), env.COZE_PRIVATE_KEY).toString('base64url')
  const response = await postJson(`${cozeApi}/api/permission/oauth2/token`, {
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    duration_seconds: 900,
  }, `${unsigned}.${signature}`)
  const { access_token: token } = await response.json()
  if (typeof token !== 'string' || !token) throw new RequestError(502, 'upstream_unavailable')
  return token
}

function answerStream(body) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  const streamedMessages = new Set()
  let pending = ''
  let answerLength = 0

  return new ReadableStream({
    async pull(controller) {
      const send = (data) => controller.enqueue(encoder.encode(JSON.stringify(data) + '\n'))
      try {
        // SSE frames can span chunks and may use either LF or CRLF.
        while (true) {
          const { done, value } = await reader.read()
          if (done) throw new Error('Incomplete stream')
          pending += decoder.decode(value, { stream: true })
          const frames = pending.split(/\r?\n\r?\n/)
          pending = frames.pop()
          if (pending.length > 256000) throw new Error('Oversized event')
          let emitted = false
          for (const frame of frames) {
            const lines = frame.split(/\r?\n/)
            const event = lines.find((line) => line.startsWith('event:'))?.slice(6).trim()
            if (event === 'conversation.chat.completed') {
              send(answerLength ? { done: true } : { error: 'empty_answer' })
              controller.close()
              await reader.cancel().catch(() => {})
              return
            }
            if (['error', 'done', 'conversation.chat.failed', 'conversation.chat.requires_action'].includes(event)) {
              throw new Error('Chat ended before completion')
            }
            const delta = event === 'conversation.message.delta'
            if (!delta && event !== 'conversation.message.completed') continue
            const data = lines.filter((line) => line.startsWith('data:'))
              .map((line) => line.slice(5).trimStart()).join('\n')
            if (!data) continue
            const message = JSON.parse(data)
            if (message.role !== 'assistant' || message.type !== 'answer' ||
                message.content_type !== 'text' || typeof message.content !== 'string' ||
                (!delta && streamedMessages.has(message.id))) continue
            if (delta) streamedMessages.add(message.id)
            answerLength += message.content.length
            if (answerLength > 32000) throw new Error('Answer too long')
            send({ text: message.content })
            emitted = true
          }
          if (emitted) return
        }
      } catch {
        send({ error: 'chat_interrupted' })
        controller.close()
        await reader.cancel().catch(() => {})
      }
    },
    cancel: () => reader.cancel(),
  })
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname
    const origin = request.headers.get('Origin')
    const headers = {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      Vary: 'Origin',
    }
    if (origin !== env.SITE_ORIGIN || !origin) {
      return Response.json({ error: 'origin_denied' }, { status: 403, headers })
    }
    Object.assign(headers, {
      'Access-Control-Allow-Origin': env.SITE_ORIGIN,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    })
    if (path !== '/session' && path !== '/chat') {
      return Response.json({ error: 'not_found' }, { status: 404, headers })
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    if (request.method !== 'POST') {
      return Response.json({ error: 'method_not_allowed' }, { status: 405, headers })
    }

    try {
      if (!env.TURNSTILE_SECRET_KEY || !env.COZE_CLIENT_ID || !env.COZE_PUBLIC_KEY_ID ||
          !env.COZE_PRIVATE_KEY || !/^\d+$/.test(env.COZE_BOT_ID ?? '') ||
          (env.CHAT_SESSION_SECRET?.length ?? 0) < 32) {
        throw new RequestError(503, 'not_configured')
      }
      const network = request.headers.get('CF-Connecting-IP') ?? 'unknown'
      if (!(await env.NETWORK_RATE.limit({ key: network })).success) {
        throw new RequestError(429, 'too_many_requests')
      }
      if (path === '/session') {
        await validateChallenge(request, env)
        return Response.json({ session: issueSession(env.CHAT_SESSION_SECRET) }, { headers })
      }

      const id = sessionId(request.headers.get('Authorization'), env.CHAT_SESSION_SECRET)
      if (!(await env.SESSION_RATE.limit({ key: id })).success) {
        throw new RequestError(429, 'too_many_requests')
      }
      const messages = readMessages(await jsonBody(request, 65536))
      const token = await cozeAccessToken(env, id)
      const response = await postJson(`${cozeApi}/v3/chat`, {
        bot_id: env.COZE_BOT_ID,
        user_id: id,
        stream: true,
        auto_save_history: false,
        additional_messages: messages,
      }, token, 90000)
      if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
        throw new RequestError(502, 'upstream_unavailable')
      }
      return new Response(answerStream(response.body), {
        headers: { ...headers, 'Content-Type': 'application/x-ndjson; charset=utf-8' },
      })
    } catch (error) {
      return Response.json(
        { error: error instanceof RequestError ? error.message : 'upstream_unavailable' },
        { status: error instanceof RequestError ? error.status : 502, headers },
      )
    }
  },
}
