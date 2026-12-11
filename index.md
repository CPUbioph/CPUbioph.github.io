---
layout: page
---

<div class="learn-home">
  <div class="learn-home-inner">
    <header class="learn-hero">
      <p class="learn-audience">面向中国药科大学学生</p>
      <h1>生物制药学习资源</h1>
      <p class="learn-description">从课程复习到科研入门，查找课件、习题和常用工具。</p>
      <a class="learn-primary" href="/courses/">
        浏览课程资料 <span aria-hidden="true">→</span>
      </a>
    </header>
    <nav class="learn-sections" aria-label="学习资源入口">
      <a href="/courses/">
        <h2>课程资料 <span aria-hidden="true">→</span></h2>
        <p>课件、历年试题与实验报告</p>
      </a>
      <a href="/tools/">
        <h2>科研工具 <span aria-hidden="true">→</span></h2>
        <p>科研绘图、编程与文献管理</p>
      </a>
      <a href="/resources/">
        <h2>资源推荐 <span aria-hidden="true">→</span></h2>
        <p>学习网站、数据库与软件服务</p>
      </a>
    </nav>
  </div>
</div>

<style scoped>
.learn-home {
  --home-background: light-dark(#fbfcff, #121827);
  --home-ink: light-dark(#162144, #e8ecfb);
  --home-secondary: light-dark(#485673, #b5c1dc);
  --home-accent: light-dark(#344cb0, #a7b5ff);
  --home-on-accent: light-dark(#fff, #131d49);
  --home-line: light-dark(#dce3f2, #35405e);
  --home-hover: light-dark(#edf1ff, #263453);

  min-height: calc(100svh - var(--vp-nav-height));
  background: var(--home-background);
  color: var(--home-ink);
}

.learn-home-inner {
  width: min(100%, 1064px);
  margin-inline: auto;
  padding-inline: clamp(20px, 5vw, 40px);
}

.learn-hero {
  padding-block: clamp(54px, 8vw, 94px) clamp(34px, 5.5vw, 62px);
  text-align: center;
}

.learn-audience {
  color: var(--home-accent);
  font-size: 0.875rem;
  font-weight: 650;
}

.learn-hero h1 {
  margin-block: 12px 16px;
  font-size: clamp(2rem, 6vw, 3.75rem);
  font-weight: 750;
  line-height: 1.15;
  letter-spacing: -0.04em;
}

.learn-description {
  max-width: 34em;
  margin-inline: auto;
  color: var(--home-secondary);
  line-height: 1.65;
}

.learn-primary {
  display: inline-flex;
  align-items: center;
  gap: 14px;
  min-height: 44px;
  margin-top: 22px;
  padding: 8px 16px;
  border-radius: 7px;
  background: var(--home-accent);
  color: var(--home-on-accent);
  font-size: 0.9rem;
  font-weight: 700;
}

.learn-primary:hover {
  box-shadow: 0 0 0 4px var(--home-hover);
}

.learn-sections {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  padding-block: 16px 40px;
  border-top: 1px solid var(--home-line);
}

.learn-sections a {
  display: block;
  min-height: 72px;
  padding: 12px 14px;
  border-radius: 8px;
}

.learn-sections a:hover {
  background: var(--home-hover);
}

.learn-sections h2 {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  font-size: 1.0625rem;
  font-weight: 700;
  line-height: 1.35;
}

.learn-sections h2 span {
  color: var(--home-accent);
}

.learn-sections p {
  margin-top: 6px;
  color: var(--home-secondary);
  font-size: 0.875rem;
  line-height: 1.5;
}

.learn-home a:focus-visible {
  outline: 2px solid var(--home-accent);
  outline-offset: 3px;
}

@media (max-width: 640px) {
  .learn-hero {
    padding-block: 48px 32px;
  }

  .learn-sections {
    grid-template-columns: 1fr;
    gap: 4px;
    padding-block: 12px 26px;
  }

  .learn-sections a {
    min-height: 64px;
    padding-block: 9px;
  }
}
</style>
