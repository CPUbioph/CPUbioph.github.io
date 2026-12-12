<script setup lang="ts">
import { ref } from 'vue'
import { useData, withBase } from 'vitepress'

const { site } = useData()
const title = site.value.description
const showTitle = ref(true)
const replay = ref(0)
</script>

<template>
  <header class="banner">
    <picture>
      <source media="(max-width: 767px)" :srcset="withBase('/brand/home-mobile.webp')" />
      <img :src="withBase('/brand/home.webp')" alt="中国药科大学 · 生物药物学院"
        width="2560" height="620" fetchpriority="high" />
    </picture>
    <h1 v-if="showTitle">
      <button type="button" title="点击重播打字效果" @click="replay++">
        <span :key="replay" class="typing"
          :style="{ '--duration': title.length * 70 + 'ms', '--steps': 'steps(' + title.length + ')' }">
          <span>{{ title }}</span>
        </span>
      </button>
    </h1>
    <button type="button" class="toggle" :aria-pressed="!showTitle"
      aria-label="仅看背景" :title="showTitle ? '仅看背景' : '显示标题'" @click="showTitle = !showTitle">
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        stroke-width="1.75" stroke-linecap="round" aria-hidden="true">
        <path d="M1 12Q12-5 23 12 12 29 1 12Z" />
        <circle cx="12" cy="12" r="3.3" />
        <path v-if="showTitle" d="M3 3l18 18" />
      </svg>
    </button>
  </header>
</template>

<style scoped>
.banner {
  position: relative;
  background: #eaf0f6;
  color: #1c3851;
}

img {
  display: block;
  width: 100%;
  height: auto;
  aspect-ratio: 2560 / 620;
}

h1 {
  position: absolute;
  top: 24.6%;
  left: 52.1%;
  transform: translate(-50%, -50%);
  white-space: nowrap;
  font: 700 2.54vw/1.4 "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif;
}

h1 button {
  display: block;
  font: inherit;
  letter-spacing: .063em;
}

.typing, .typing > span { display: block; }

@media (prefers-reduced-motion: no-preference) {
  /* Reserve the full title width so the first character never shifts. */
  .typing > span {
    animation: reveal var(--duration) var(--steps);
  }

  .typing::after {
    content: "";
    position: absolute;
    top: 83%;
    left: 100%;
    width: .45em;
    height: .065em;
    background: currentColor;
    animation: type var(--duration) var(--steps), blink 1.1s steps(1) var(--duration) infinite;
  }
}

@keyframes reveal {
  from { clip-path: inset(0 100% 0 0); }
  to { clip-path: inset(0); }
}

@keyframes type {
  from { left: 0; }
  to { left: 100%; }
}

@keyframes blink {
  0% { opacity: .8; }
  56% { opacity: 0; }
}

.toggle {
  position: absolute;
  bottom: 14px;
  right: 18px;
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border: 1px solid #17436220;
  border-radius: 50%;
  background: #ffffffab;
  color: #1c5c79;
}

@media (hover: hover) {
  .banner:not(:hover) .toggle[aria-pressed="false"]:not(:focus-visible) { opacity: 0; }
}

@media (max-width: 767px) {
  img { aspect-ratio: 1170 / 612; }
  h1 { top: 30%; left: 50%; font-size: 4.94vw; }
  h1 button { letter-spacing: .071em; }
  .toggle { bottom: 6px; right: 8px; width: 32px; height: 32px; }
}
</style>
