<script setup lang="ts">
import { nextTick, ref } from 'vue'

type Turnstile = {
  render: (element: HTMLElement, options: Record<string, unknown>) => string
  remove: (id: string) => void
}

type Message = { role: 'user' | 'assistant'; text: string }

class AssistantError extends Error {}

const backend = (import.meta.env.VITE_CHAT_BACKEND_URL || '').trim().replace(/\/+$/, '')
const siteKey = (import.meta.env.VITE_CHAT_TURNSTILE_SITE_KEY || '').trim()
const enabled = Boolean(backend && siteKey)
const title = 'CPUbioph 学习资料助手'
const opened = ref(false)
const busy = ref(false)
const verifying = ref(false)
const draft = ref('')
const messages = ref<Message[]>([])
const pendingQuestion = ref('')
const pendingAnswer = ref('')
const problem = ref('')
const scrollArea = ref<HTMLElement>()
const challengeArea = ref<HTMLElement>()
const input = ref<HTMLTextAreaElement>()
const launcher = ref<HTMLButtonElement>()
let ticket = ''
let turnstileLoader: Promise<Turnstile> | undefined

function loadTurnstile(): Promise<Turnstile> {
  const getInstance = () => (window as Window & { turnstile?: Turnstile }).turnstile
  const existing = getInstance()
  if (existing) return Promise.resolve(existing)
  if (!turnstileLoader) {
    turnstileLoader = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      const timeout = window.setTimeout(() => finish(), 15000)
      function finish(instance?: Turnstile) {
        window.clearTimeout(timeout)
        if (instance) {
          resolve(instance)
        } else {
          script.remove()
          turnstileLoader = undefined
          reject(new AssistantError('暂时无法加载验证，请稍后重试。'))
        }
      }
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
      script.async = true
      script.onload = () => finish(getInstance())
      script.onerror = () => finish()
      document.head.append(script)
    })
  }
  return turnstileLoader
}

function post(path: string, data: unknown, authorization = '') {
  const headers = new Headers({ 'Content-Type': 'application/json' })
  if (authorization) headers.set('Authorization', `Bearer ${authorization}`)
  return fetch(backend + path, {
    method: 'POST',
    headers,
    body: JSON.stringify(data),
    cache: 'no-store',
    credentials: 'omit',
    signal: AbortSignal.timeout(100000),
  })
}

async function startSession() {
  verifying.value = true
  let instance: Turnstile | undefined
  let widget: string | undefined
  let expire: number | undefined
  try {
    instance = await loadTurnstile()
    await nextTick()
    const node = challengeArea.value
    if (!node) throw new AssistantError('请重新打开助手。')
    const challenge = await new Promise<string>((resolve, reject) => {
      const fail = () => reject(new AssistantError('访客验证未完成，请重试。'))
      expire = window.setTimeout(fail, 120000)
      widget = instance!.render(node, {
        sitekey: siteKey,
        action: 'learn_chat',
        size: node.clientWidth < 324 ? 'compact' : 'flexible',
        callback: resolve,
        'error-callback': fail,
        'expired-callback': fail,
      })
    })
    const response = await post('/session', { challenge })
    const body = await response.json()
    if (!response.ok || typeof body.session !== 'string') {
      throw new AssistantError(response.status === 429 ? '请求太频繁，请稍后再试。' : '助手暂时无法建立会话，请稍后再试。')
    }
    ticket = body.session
  } finally {
    window.clearTimeout(expire)
    if (widget) instance?.remove(widget)
    verifying.value = false
  }
}

function scrollToLatest() {
  void nextTick(() => {
    if (scrollArea.value) scrollArea.value.scrollTop = scrollArea.value.scrollHeight
  })
}

async function readAnswer(response: Response) {
  if (response.status === 429) throw new AssistantError('提问太频繁，请稍后再试。')
  if (!response.ok || !response.body) throw new AssistantError('助手暂时无法回复，请稍后再试。')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let partial = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      partial += decoder.decode(value, { stream: true })
      const lines = partial.split('\n')
      partial = lines.pop() ?? ''
      for (const line of lines) {
        if (!line) continue
        const item = JSON.parse(line)
        if (item.done === true && pendingAnswer.value.trim()) return pendingAnswer.value
        if (item.error) throw new AssistantError('本次回复中断，请重试。')
        if (typeof item.text === 'string') {
          pendingAnswer.value += item.text
          scrollToLatest()
        }
      }
    }
    throw new AssistantError('本次回复中断，请重试。')
  } finally {
    await reader.cancel().catch(() => {})
  }
}

async function ask() {
  const question = draft.value.trim()
  if (!question || busy.value) return
  busy.value = true
  problem.value = ''
  pendingQuestion.value = question
  pendingAnswer.value = ''
  const context = {
    messages: [
      ...messages.value.slice(-8).map((item) => ({ ...item, text: item.text.slice(0, 1500) })),
      { role: 'user', text: question },
    ],
  }
  scrollToLatest()
  try {
    if (!ticket) await startSession()
    let reply = await post('/chat', context, ticket)
    if (reply.status === 401) {
      ticket = ''
      await startSession()
      reply = await post('/chat', context, ticket)
    }
    const answer = await readAnswer(reply)
    messages.value.push({ role: 'user', text: question }, { role: 'assistant', text: answer })
    draft.value = ''
  } catch (error) {
    problem.value = error instanceof AssistantError
      ? error.message : '暂时无法连接助手，请稍后再试。'
  } finally {
    pendingQuestion.value = ''
    pendingAnswer.value = ''
    busy.value = false
    scrollToLatest()
  }
}

function toggle() {
  opened.value = !opened.value
  void nextTick(() => {
    if (opened.value) {
      input.value?.focus()
      scrollToLatest()
    } else {
      launcher.value?.focus()
    }
  })
}

function answerParts(text: string) {
  return text.split(/(https?:\/\/[^\s<>()\]（）【】「」"'，。；！？、]+)/g)
}
</script>

<template>
  <div v-if="enabled" class="learn-chat" @keydown.esc.stop="opened && toggle()">
    <section v-show="opened" id="learn-chat-window" class="learn-chat-window" :aria-label="title">
      <header>
        <strong>{{ title }}</strong>
        <button type="button" class="learn-chat-close" aria-label="关闭聊天" @click="toggle">×</button>
      </header>
      <div ref="scrollArea" class="learn-chat-messages" aria-label="对话记录">
        <p v-if="!messages.length && !pendingQuestion" class="learn-chat-empty">可以问我课程资料在哪里，或如何查找科研工具。</p>
        <p v-for="(message, index) in messages" :key="index" :class="message.role">
          <span class="visually-hidden">{{ message.role === 'user' ? '你' : '助手' }}：</span>
          <template v-if="message.role === 'user'">{{ message.text }}</template>
          <template v-else>
            <template v-for="(part, partIndex) in answerParts(message.text)" :key="partIndex">
              <a v-if="partIndex % 2" :href="part" target="_blank" rel="noopener noreferrer">{{ part }}</a>
              <template v-else>{{ part }}</template>
            </template>
          </template>
        </p>
        <p v-if="pendingQuestion" class="user">{{ pendingQuestion }}</p>
        <p v-if="pendingAnswer" class="assistant">{{ pendingAnswer }}</p>
        <p v-else-if="busy" class="learn-chat-empty" role="status">{{ verifying ? '正在验证访客…' : '正在等待助手回复…' }}</p>
      </div>
      <div v-show="verifying" ref="challengeArea" class="learn-chat-challenge"></div>
      <p v-if="problem" class="learn-chat-error" role="alert">{{ problem }}</p>
      <form @submit.prevent="ask">
        <textarea ref="input" v-model="draft" rows="2" maxlength="1500" aria-label="输入问题"
          placeholder="输入你的问题" :disabled="busy"></textarea>
        <button type="submit" :disabled="busy || !draft.trim()">发送</button>
      </form>
    </section>
    <button ref="launcher" type="button" class="learn-chat-launch" aria-controls="learn-chat-window"
      :aria-expanded="opened" @click="toggle">{{ opened ? '收起助手' : '学习资料助手' }}</button>
  </div>
</template>

<style scoped>
.learn-chat {
  position: fixed;
  display: grid;
  justify-items: end;
  gap: 10px;
  z-index: 60;
  inset-inline-end: max(18px, env(safe-area-inset-right));
  inset-block-end: max(18px, env(safe-area-inset-bottom));
}

.learn-chat-window {
  width: min(384px, calc(100vw - 36px));
  height: min(520px, calc(100dvh - 116px));
  display: flex;
  flex-direction: column;
  border: 1px solid var(--vp-c-divider);
  border-radius: 15px;
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
  box-shadow: 0 10px 40px rgb(24 37 76 / 15%);
}

.learn-chat-window header, .learn-chat-window form {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px;
}

.learn-chat-window header { border-bottom: 1px solid var(--vp-c-divider); }
.learn-chat-window form { border-top: 1px solid var(--vp-c-divider); }
.learn-chat-close { min-width: 40px; min-height: 40px; font-size: 22px; }
.learn-chat-messages {
  display: flex;
  flex: 1;
  min-height: 0;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
  overflow: auto;
}
.learn-chat-messages p {
  max-width: 95%;
  padding: 8px 10px;
  border-radius: 9px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.learn-chat-messages .assistant { align-self: start; background: var(--vp-c-bg-soft); }
.learn-chat-messages a { color: var(--vp-c-brand-1); text-decoration: underline; }
.learn-chat-messages .user { align-self: end; background: var(--vp-c-brand-soft); }
.learn-chat-empty { color: var(--vp-c-text-2); }
.learn-chat-error { padding: 4px 12px 8px; color: var(--vp-c-danger-1); }
.learn-chat-challenge { padding: 0 12px; }
.learn-chat-window textarea {
  flex: 1;
  min-width: 0;
  padding: 6px 9px;
  resize: vertical;
  max-height: 40vh;
  border: 1px solid var(--vp-c-divider);
  border-radius: 7px;
  color: inherit;
  background: var(--vp-c-bg-soft);
}
.learn-chat-launch, .learn-chat-window button[type="submit"] {
  min-height: 44px;
  padding: 6px 13px;
  border-radius: 9px;
  background: var(--vp-button-brand-bg);
  color: var(--vp-button-brand-text);
  font-weight: 650;
}
.learn-chat-window button:disabled { opacity: 0.55; }
.learn-chat :is(button, textarea):focus-visible { outline: 2px solid var(--vp-c-brand-1); outline-offset: 2px; }
.visually-hidden { position: absolute; width: 1px; height: 1px; clip-path: inset(50%); overflow: hidden; }
</style>
