# Zipp for Reddit

面向中文用户的极简 Reddit 双语阅读与发帖翻译插件（MV3 零构建原生 Chrome 扩展，MIT 开源）。

## 核心功能

- **阅读就地变中文**：Reddit 首页信息流、版块列表、搜索结果页以及帖子标题、正文摘要与嵌套评论**就地替换为流畅中文**，不破坏原网页与盖楼排版；句末附极淡 **`⇄`** 开关（悬停或点击即可查看原文 / 切回 **`⇄ 译`**），几乎无感融入页面。
- **写帖中译英**：直接在 Reddit 评论或发帖框打中文，点击原生发送按钮的瞬间自动翻译为地道 Reddit 英文发出；工具栏附 **`文 · 保持中文`** 开关，需要发中文原文时点亮即可；支持「跟随对方语言」或「总是英文」。
- **去 `?tl=` 强翻与白名单**：自动去除 URL 中强制带出的 `?tl=` 机翻参数，让你看原始上下文；支持针对特定板块（`r/...`）或账号（`u/...`）设置永不翻译白名单，并支持「仅屏蔽 `?tl=` 机翻」模式。
- **可选防引战折叠**：开启「屏蔽谩骂」并配合 AI 模型时，自动识别并折叠纯人身攻击、歧视辱骂或暴力威胁回复（点击折叠条可随时展开查看）。
- **零后端隐私安全**：无任何自有服务器，也不收集任何数据。所有设置与 API Key 仅保存在本地 `chrome.storage.local`；支持 Claude、OpenAI、Gemini、DeepSeek、本地 Ollama 及任意 OpenAI 兼容接口；未填 Key 或超时时自动退回免费 Google 翻译兜底。

## 界面预览

| 默认工作台 | 翻译引擎与 API Key 设置 |
| :---: | :---: |
| <img src="docs/popup.png" width="320" alt="Zipp for Reddit 工作台" /> | <img src="docs/popup-engine.png" width="320" alt="Zipp for Reddit 翻译引擎设置" /> |

## 安装使用（无需构建，10 秒加载）

1. 克隆或下载本仓库源码：
   ```bash
   git clone https://github.com/dayu-999/zipp-for-reddit.git
   ```
2. 在 Chrome 地址栏打开 `chrome://extensions`，开启右上角 **「开发者模式」**。
3. 点击左上角 **「加载已解压的扩展程序」**，选择本仓库里的 `extension/` 文件夹即可直接使用。

## 快捷键与常用操作

- **`Alt + R`**：一键开启 / 关闭当前页面翻译。
- **点击浏览器工具栏 Zipp 图标**：打开工作台面板，可切换各模块开关、管理不翻译白名单，并在底部抽屉选择服务商、填写 API Key 并测速保存。

## 目录结构

```text
zipp-for-reddit/
├── extension/          # Chrome MV3 扩展源码（可直接加载）
│   ├── manifest.json
│   ├── background.js
│   ├── content.js
│   ├── content.css
│   ├── tl_strip.js
│   ├── popup.html / popup.css / popup.js
│   ├── lib/            # 核心翻译流式解析与配置校验（zero-dep ESM）
│   └── icons/
├── tests/              # 单元测试与 Chrome MV3 E2E 自动化测试
├── docs/               # 界面截图
├── PRIVACY.md          # 隐私说明
└── LICENSE             # MIT 开源协议
```

## 开源许可

基于 [MIT License](LICENSE) 开源。详细隐私说明见 [PRIVACY.md](PRIVACY.md)。本项目为独立开源工具，与 Reddit, Inc. 无关。
