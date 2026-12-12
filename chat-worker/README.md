# 部署 Learn in CPU 聊天助手（FastGPT 版）

网站继续由 GitHub Pages 发布。Cloudflare Worker 负责访客验证（Turnstile）、限流、调用 FastGPT 应用接口并流式转发文本回复。浏览器只发送问题和当前标签页的最近对话，FastGPT 应用密钥仅保存在 Worker 加密变量中，不会暴露到前端。

## 1. FastGPT 后台准备

1. 在 FastGPT 创建知识库并导入本地知识库文件（如 `../knowledge-base/fastgpt-qa.csv`）。
2. 创建对话型 Agent，关联知识库并填入系统提示词（参考 `../knowledge-base/system-prompt.md`），调试通过后点击 **保存并发布**。
3. 打开该 Agent 的 **发布渠道 → API 访问**：
   - 核对 **API 根地址** 与 `chat-worker/wrangler.toml` 中的 `FASTGPT_API_BASE` 一致（默认为 `https://cloud.fastgpt.cn/api`）。
   - 点击 **新建 API 密钥**，复制生成的绑定应用密钥（`fastgpt-...`），直接录入下方 Cloudflare Worker 的 Secret。

> 如果此前用过旧版扣子 PAT / OAuth 凭证，请在扣子后台确认是否已撤销；原有 Worker 里不再使用的旧 `COZE_*` 密钥也可一并清理。

## 2. Cloudflare 配置与部署

1. 在 Cloudflare **Turnstile** 创建 Managed 小组件，允许的主机名填写 `cpubioph.github.io`。记录公开的 **Site Key**，并把 **Secret Key** 存入 Worker。
2. 登录 Wrangler 并从 `learn-in-cpu-vitepress` 根目录部署 Worker：

```powershell
npx wrangler@4.173.1 deploy --config chat-worker/wrangler.toml
```

3. 在 Cloudflare Worker（`learn-in-cpu-chat`）的 **Settings → Variables and Secrets** 中，以 **Secret** 类型添加以下 3 个密钥（或通过 `npx wrangler secret put <名称> --config chat-worker/wrangler.toml` 写入）：

| 密钥名称 | 说明 |
| --- | --- |
| `FASTGPT_API_KEY` | FastGPT 中为该 Agent 新建的 API 密钥（`fastgpt-...`） |
| `TURNSTILE_SECRET_KEY` | Cloudflare Turnstile 的 Secret Key |
| `CHAT_SESSION_SECRET` | 至少 32 字节的随机字符串，用于签发访客会话 |

生成随机 `CHAT_SESSION_SECRET` 示例（PowerShell / Node.js）：

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

## 3. GitHub Pages 启用前端浮窗

在 GitHub 仓库 **Settings → Secrets and variables → Actions → Variables** 添加以下 2 个公开变量：

- `CHAT_BACKEND_URL`：Worker 的 HTTPS 根地址，例如 `https://learn-in-cpu-chat.<你的子域>.workers.dev`（不要带尾部路径）
- `CHAT_TURNSTILE_SITE_KEY`：Turnstile 的公开 Site Key

添加完变量后，推送代码到 `main` 分支（或在 GitHub Actions 手动触发一次 `Deploy VitePress site to Pages`），站点构建时即会自动显示右下角「学习资料助手」浮窗。

## 4. 本地测试

在 `learn-in-cpu-vitepress` 根目录运行 Worker 单元测试：

```powershell
node --test chat-worker/index.test.mjs
```
