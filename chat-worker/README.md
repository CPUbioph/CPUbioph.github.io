# 部署 Learn in CPU 聊天助手

网站继续由 GitHub Pages 发布。Cloudflare Worker 负责访客验证、调用扣子和流式转发文本。浏览器发送问题和当前标签页的最近对话，所用的扣子访问令牌只在 Worker 内部使用。

## 扣子后台

1. 打开现有「CPUbioph 学习资料助手」。在发布页勾选 **API 服务** 并发布。若该渠道已经发布，保留现有智能体 ID 和发布配置。
2. 打开 **API & SDK → 授权 → OAuth 应用 → 创建新应用**。应用类型选 **普通**，客户端类型选 **服务类应用**，授权方式为 **AppAuth / OAuth JWT**。
3. 只开启 **Bot 管理 → chat（发起对话）**，完成授权。若授权页可选访问范围，选择助手所在的工作空间。
4. 单击 **创建 Key**，记录 OAuth 应用的 **Client ID** 和对应的 **Public Key ID**。将下载的 `private_key.pem` 直接录入 Cloudflare Worker 的加密变量。

旧 PAT 可在 **API & SDK → 授权 → 个人访问令牌** 核对。已泄露的令牌若仍有效，应在扣子后台撤销。

[扣子 OAuth JWT 配置](https://docs.coze.cn/developer_guides_oauth_jwt) · [发起对话 API 权限](https://docs.coze.cn/developer_guides_chat_v3)

## Cloudflare

1. 在 **Turnstile** 创建 Managed 小组件。允许的主机名填 `cpubioph.github.io`。记录公开的 Site Key，并把 Secret Key 存入 Worker。
2. 用 Cloudflare 账号登录 Wrangler。从仓库根目录运行 `npx wrangler@4.173.1 deploy --config chat-worker/wrangler.toml`。Worker 名称为 `learn-in-cpu-chat`，可先使用账号的 `workers.dev` 子域。
3. 在 Worker 的 **Settings → Variables and Secrets** 中，使用 **Secret** 类型添加以下值。

| 密钥名称 | 值 |
| --- | --- |
| `COZE_CLIENT_ID` | 扣子 OAuth 应用的 Client ID |
| `COZE_PUBLIC_KEY_ID` | 与所用私钥对应的 Public Key ID |
| `COZE_PRIVATE_KEY` | 私钥 PEM 的完整内容，包含首尾行 |
| `TURNSTILE_SECRET_KEY` | Turnstile Secret Key |
| `CHAT_SESSION_SECRET` | 独立的至少 32 字节随机值 |

可在自己的终端用 `openssl rand -hex 32` 生成签发访客会话所用的随机值。以上敏感值直接录入 Cloudflare，私钥文件存放在仓库之外。

[Cloudflare Worker 密钥](https://developers.cloudflare.com/workers/configuration/secrets/) · [Turnstile 配置](https://developers.cloudflare.com/turnstile/get-started/)

## GitHub Pages 切换

在仓库 **Settings → Secrets and variables → Actions → Variables** 添加公开变量。

- `CHAT_BACKEND_URL` 为 Worker 的 HTTPS 根地址，例如 `https://learn-in-cpu-chat.example.workers.dev`。
- `CHAT_TURNSTILE_SITE_KEY` 为 Turnstile 的公开 Site Key。

生效前用目标读者所在网络确认 Worker 与 Turnstile 可访问。用两个独立浏览器会话分别验证首次提问、流式回复和各自的后续追问。切换后检查发布产物已去掉旧 PAT。

本版支持文本问答和资源链接。当前标签页保留对话上下文，刷新页面后开始新对话。
