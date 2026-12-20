# 译境 · 沉浸式双语翻译 (Chrome 扩展)

一款类「沉浸式翻译」风格的 Chrome 浏览器扩展（Manifest V3），专注**网页中英文双向双语对照阅读**，不破坏原网页排版，免构建即可直接加载使用。

## 核心功能

- **沉浸式双语对照排版**：智能识别网页正文段落、标题、列表（含嵌套列表）、表格与动态加载内容，将译文自然插入到原文下方，自动跳过代码块（`<pre>`/`<code>`）、脚本、输入框和不可翻译区域。
- **中英文智能双向互译**：自动检测段落语言（英文 → 简体中文 / 中文 → 英文），也支持手动锁定「英 → 中」或「中 → 英」。
- **6 种沉浸式译文视觉样式**：
  1. **经典左竖线**（默认）
  2. **虚线下划线**
  3. **柔和背景块**
  4. **纯净双语**
  5. **弱化译文**
  6. **模糊学习模式**（鼠标悬停显现译文）
  - 同时支持一键切换 **双语对照 / 仅看译文**，以及自定义主题强调色。
- **多翻译引擎支持**：
  - **Google 翻译（免费免配置）**：默认启用，开箱即用。
  - **AI 大模型（OpenAI 兼容接口）**：内置 DeepSeek、OpenAI、硅基流动、OpenRouter、Ollama 本地模型预设，支持批量语境翻译与风格定制。
  - **DeepL API**：支持 Free (`:fx`) 与 Pro API Key。
- **高性能视口懒加载与 SPA 适配**：结合 `IntersectionObserver` 优先翻译当前视口附近段落，结合 `MutationObserver` 自动跟进无限滚动与动态评论区，内置 LRU 缓存与并发批次队列。
- **高效交互方式**：
  - **右侧可拖动悬浮球**：一键切换整页翻译，悬停呼出快捷模式/设置菜单。
  - **划词翻译气泡**：选中文本即可翻译，支持一键复制与语音朗读（Web Speech API）。
  - **悬停单段翻译**：鼠标悬停任意段落，单按 `Alt` 键即可单独翻译/收起该段落。
  - **全局快捷键**：`Alt+A` 切换整页双语翻译，`Alt+S` 切换双语/仅译文。
  - **站点规则**：支持对特定域名设置「自动翻译」或「永不翻译」。

## 安装方法（Chrome / Edge / Brave）

1. 打开浏览器扩展管理页：`chrome://extensions/`
2. 打开右上角的 **开发者模式（Developer mode）**
3. 点击左上角 **加载已解压的扩展程序（Load unpacked）**
4. 选择本项目文件夹：`immersive-bilingual-translator`
5. 建议在浏览器工具栏点击拼图图标，将 **译境** 固定到工具栏即可使用！

## 目录结构

```text
immersive-bilingual-translator/
├── manifest.json                 # Chrome MV3 扩展清单
├── icons/                        # 16/32/48/128 高清图标与 SVG 源文件
├── src/
│   ├── shared/
│   │   ├── constants.js          # 全局配置常量与预设 (ESM)
│   │   ├── storage.js            # chrome.storage 同步封装 (ESM)
│   │   └── lang-detect.js        # 中英文语言识别与跳过启发式算法
│   ├── background/
│   │   ├── translators.js        # Google / OpenAI 兼容大模型 / DeepL 引擎与缓存
│   │   └── service-worker.js     # MV3 后台服务、右键菜单、快捷键与消息路由
│   ├── content/
│   │   ├── defaults.js           # 内容脚本默认配置与存储封装
│   │   ├── dom-extractor.js      # 智能 DOM 段落提取、双语注入与无损还原
│   │   ├── ui-widgets.js         # Shadow DOM 隔离的悬浮球、划词气泡与提示
│   │   ├── content.js            # 视口懒加载队列、SPA 监听与交互协调器
│   │   └── content.css           # 6 种沉浸式双语样式与暗色模式适配
│   ├── popup/                    # 工具栏弹出快捷控制面板
│   └── options/                  # 完整设置页（含实时排版预览与引擎测试）
└── tests/                        # 自动化单元测试与本地双语演示页面
```

## 运行单元测试

```bash
node --test tests/core.test.mjs
```
