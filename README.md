<p align="center">
  <img src="docs/hero-logo.png" width="520" alt="Reddit 中文翻译插件 Zipp for Reddit ⇄ Reddit 汉化" />
</p>

<h1 align="center">Reddit 中文翻译插件 · 一键汉化 Reddit 网站</h1>

<p align="center"><b>一款免费开源的 Reddit 翻译 Chrome 插件：英文帖子、首页信息流、搜索结果与盖楼评论就地无感翻译成中文；回帖与发帖打中文，发送瞬间自动译成地道英文。</b></p>

<p align="center">解决刷 Reddit 全是英文看不懂、右键整页机翻破坏排版、回帖还要切去翻译软件的痛点，装上即享近似 Reddit 中文版的无障碍阅读与讨论体验。</p>

---

如果你一直在找好用的 **Reddit 翻译插件 / Reddit 汉化扩展 / Reddit 中文工具**（兼容 Chrome、Microsoft Edge、Arc、Brave 等所有 Chromium 浏览器），**Zipp for Reddit**（Chrome MV3 原生零构建扩展）一次性搞定看帖与发言：

### 核心功能

- **Reddit 网页就地汉化（无感替换不破坏排版）**：自动把 Reddit 首页信息流、各板块（Subreddit）列表、站内搜索页、帖子标题、正文摘要与多层嵌套评论就地翻译成自然中文；句末只保留极淡 **`⇄`** 微小按钮，悬停或点击即可对照原文 / 切回 **`⇄ 译`**。
- **中文发帖与评论中译英**：直接在 Reddit 评论框或发帖框输入中文，点击原生发送按钮瞬间静默翻译为地道 Reddit 英文发出；支持 **「跟随对方语言」**（回复中文帖不翻译）或 **「总是英文」**，工具栏带 **`文 · 保持中文`** 开关。
- **自动去除 `?tl=` 强制机翻与白名单**：自动清洗 URL 中的 `?tl=` 参数避免劣质机翻抢占原页面；支持为指定板块（`r/...`）或账号（`u/...`）加入永不翻译白名单，也支持「仅屏蔽 `?tl=` 机翻」。
- **屏蔽谩骂与引战折叠**：接入大模型时可自动识别并折叠纯人身攻击、歧视辱骂或暴力威胁回复（点击折叠条可随时展开）。
- **免费 Google 翻译 + 自带 AI Key（零后端隐私）**：装好不用配 Key 就能走免费 Google 翻译直接用；也支持 **DeepSeek、OpenAI (GPT)、Claude、Google Gemini、本地 Ollama** 及任意 OpenAI 兼容接口（SiliconFlow 硅基流动、OpenRouter 等）。无自有服务器，设置与 Key 仅存本地浏览器。

## 界面预览

| 默认工作台 | 翻译引擎与 API Key 设置 |
| :---: | :---: |
| <img src="docs/popup.png" width="320" alt="Reddit 中文翻译插件工作台界面" /> | <img src="docs/popup-engine.png" width="320" alt="Reddit 翻译插件支持 DeepSeek GPT Claude Gemini Ollama 设置" /> |

## 安装

**方式一：下载现成安装包（推荐 · 免克隆）**

1. 打开本仓库 [Releases 页面](https://github.com/dayu-999/zipp-for-reddit/releases)，下载最新的 **`zipp-for-reddit-v0.1.0.zip`** 并解压。
2. Chrome（或 Edge）地址栏打开 `chrome://extensions`（Edge 为 `edge://extensions`），开启右上角 **「开发者模式」**。
3. 点击左上角 **「加载已解压的扩展程序」**，直接选中刚才解压出来的文件夹（能看到 `manifest.json` 的那一层）即可。

**方式二：从源码安装**

1. 下载本仓库（不会用命令行可点右上角绿色 **`<> Code` → `Download ZIP`** 解压；或执行 `git clone https://github.com/dayu-999/zipp-for-reddit.git`）。
2. 浏览器打开 `chrome://extensions`，开启 **「开发者模式」**。
3. 点击 **「加载已解压的扩展程序」**，选中仓库里的 **`extension/`** 子文件夹。

**开始使用**：装好后直接刷 [reddit.com](https://www.reddit.com)（同时支持新版 `www.reddit.com`、`sh.reddit.com` 与经典版 `old.reddit.com`）就会自动翻成中文；按 **`Alt + R`**（Mac 为 **`Option + R`**）随时切换开启/关闭翻译。点浏览器右上角 Zipp 图标，点底部 **「展开设置 ▾」** 即可切换大模型并 **「测试并保存」**。

## 常见使用问题（FAQ）

- **Reddit 怎么设置成中文 / 有中文插件吗？**  
  Reddit 官方暂未提供完整的简体中文界面与帖子实时翻译。安装本 **Reddit 汉化翻译扩展** 后，帖子标题、信息流摘要、搜索结果和评论区都会自动替换为流畅中文，是目前最接近原生态「Reddit 中文版」的浏览器方案。
- **支持哪些浏览器？**  
  基于标准 Chrome Manifest V3 开发，支持 **Google Chrome、Microsoft Edge、Arc、Brave、Opera** 等所有 Chromium 内核浏览器。
- **和浏览器自带“右键翻译此页”有什么区别？**  
  浏览器整页机翻会把按钮、时间、导航栏全部粗暴翻乱且经常卡住 Reddit 动态加载，也无法让你“打中文自动变英文回复”。本插件只精准翻译帖子与评论正文、支持社区黑话与缩写意译（如 `TL;DR`、`IMO`、`OP`、`YMMV`），还能写帖中译英并保留原版排版。
- **不买 API Key 能免费使用吗？**  
  可以。不填任何 Key 安装后默认走免费 Google 翻译接口直接可用；填入 DeepSeek / GPT / Claude / Gemini / Ollama 等模型 Key 后翻译质量和俚语地道程度会更好。

## 隐私与开源许可

- **隐私说明**：完整规则见 [PRIVACY.md](PRIVACY.md)。
- **开源协议**：基于 [MIT License](LICENSE) 开源。本项目为独立开源工具（Reddit Chinese Translator / Reddit 中文翻译扩展），与 Reddit, Inc. 无关。
