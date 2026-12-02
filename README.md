<p align="center">
  <img src="docs/hero-logo.png" width="520" alt="Zipp for Reddit ⇄ 翻译 Reddit 网站" />
</p>

<h1 align="center">一键翻译 Reddit 网站</h1>

<p align="center"><b>Reddit 上的英文原帖、摘要与评论就地无感变成流畅中文；你直接打中文回复，发送瞬间自动译成地道英文。</b></p>

<p align="center">不用再一句句复制去查翻译，像逛中文社区一样无障碍刷遍 Reddit，同时顺手用中文参与全球讨论。</p>

---

想看 Reddit 上一手技术、AI、出海与海外社区讨论，又懒得每条复制去翻译，本插件（Chrome MV3 零构建原生扩展）直接解决这件事：

- **读（就地变中文）**：首页信息流、版块列表、搜索结果页与帖子评论**就地替换为流畅中文**，不破坏盖楼与卡片排版；句末只留极淡 **`⇄`** 开关（悬停或点击即可查看原文 / 切回 **`⇄ 译`**），几乎无感融入页面。
- **写（发帖顺手译英文）**：直接在评论或发帖框打中文，点击原生发送按钮瞬间自动翻成地道 Reddit 英文发出；工具栏附 **`文 · 保持中文`** 开关；支持「跟随对方语言」或「总是英文」。
- **去 `?tl=` 强翻与白名单**：自动去掉链接里的强制 `?tl=` 机翻参数；支持给指定板块（`r/...`）或账号（`u/...`）设置永不翻译白名单，或切换「仅屏蔽 `?tl=` 机翻」。
- **屏蔽谩骂**：配合 AI 模型自动识别并折叠纯人身攻击、歧视辱骂或暴力威胁回复（点击折叠条可随时展开查看）。
- **自带 Key / 零后端隐私**：无自有服务器、不收集任何数据，配置与 Key 仅保存在本机浏览器；支持 Claude、OpenAI、Gemini、DeepSeek、本地 Ollama 及兼容接口，未填 Key 时自动走免费 Google 翻译兜底。

## 界面预览

| 默认工作台 | 翻译引擎与 API Key 设置 |
| :---: | :---: |
| <img src="docs/popup.png" width="320" alt="Zipp for Reddit 工作台" /> | <img src="docs/popup-engine.png" width="320" alt="Zipp for Reddit 翻译引擎设置" /> |

## 安装

**方式一：下载现成安装包（推荐 · 免克隆）**

1. 打开本仓库右侧或顶部的 [Releases 页面](https://github.com/dayu-999/zipp-for-reddit/releases)，下载最新的 **`zipp-for-reddit-v0.1.0.zip`** 并解压。
2. Chrome 地址栏打开 `chrome://extensions`，打开右上角 **「开发者模式」**。
3. 点击左上角 **「加载已解压的扩展程序」**，直接选中刚才解压出来的文件夹（能看到 `manifest.json` 的那一层）即可。

**方式二：从源码安装**

1. 下载本仓库（不会用命令可点本页右上角绿色 **`<> Code` → `Download ZIP`** 解压；或终端执行 `git clone https://github.com/dayu-999/zipp-for-reddit.git`）。
2. Chrome 打开 `chrome://extensions`，开启右上角 **「开发者模式」**。
3. 点击 **「加载已解压的扩展程序」**，选中仓库里的 **`extension/`** 子文件夹。

**开始使用**：装好后直接刷 [reddit.com](https://www.reddit.com) 就会自动翻译（默认走**免费 Google 翻译**，无需配置直接可用）。如需切换更地道的大模型，点浏览器右上角 Zipp 图标，展开底部 **「展开设置 ▾」** 填好 API Key 后点 **「测试并保存」**。

快捷键 **`Alt + R`**（Mac 为 **`Option + R`**）随时开启 / 关闭当前页面翻译。

## 隐私与开源许可

- **隐私说明**：完整规则见 [PRIVACY.md](PRIVACY.md)。
- **开源协议**：基于 [MIT License](LICENSE) 开源。本项目为独立开源工具，与 Reddit, Inc. 无关。
