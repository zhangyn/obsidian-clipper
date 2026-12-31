# Obsidian 网页剪藏（Chrome 扩展）

把网页正文一键保存到**本地 Obsidian Vault** 的 Chrome Manifest V3 扩展。

- 自动提取正文（去除导航、侧边栏、评论、广告等干扰）
- 转成干净的 Markdown（标题、列表、代码块、表格、引用、图片、链接）
- **图片本地化**：下载正文图片到 Vault 附件目录（默认 `Clips/_attachments`，可自定义），按内容 SHA-256 哈希命名去重，笔记里的图片链接自动改写为相对路径；下载失败（防盗链 / 超大 / 非图片）时自动保留原 URL，不影响笔记保存
- 自动写入 YAML Frontmatter（标题、来源、作者、发布时间、标签）
- 支持两种保存通道：
  1. **Local REST API（推荐）**：直接写入 Vault，支持长文 / 追加 / 指定文件夹，可静默保存
  2. **`obsidian://` 协议（免插件）**：通过剪贴板唤起 Obsidian 创建笔记
- 支持工具栏弹窗、右键菜单、快捷键 `Alt+Shift+O`
- 支持只保存选中文字 / 正文附带选中文字
- 所有数据只在本机流转，不经过任何第三方服务器

> 现成替代品：官方 [Obsidian Web Clipper](https://obsidian.md/clipper)、[Obsidian Web（需 Local REST API）](https://github.com/coddingtonbear/obsidian-web)、[obsidian-bookmarker](https://github.com/sbtourist/obsidian-bookmarker)。本扩展是自包含实现，方便按自己的模板和 Vault 规则定制。

---

## 安装（加载已解压的扩展程序）

1. 打开 Chrome，地址栏输入 `chrome://extensions/`
2. 打开右上角 **开发者模式**
3. 点击 **加载已解压的扩展程序**，选择本目录：
   `C:\Users\hn_zh\Documents\obsidian-clipper`
4. 建议把扩展图标固定到工具栏

> 也可以用 `obsidian-clipper.zip` 分发：解压后再按上述步骤加载。

---

## 配置方式 A：Local REST API（推荐）

1. 打开 Obsidian → 设置 → 第三方插件 → 关闭「安全模式」→ 浏览并安装 **Local REST API**（作者 coddingtonbear）→ 启用
2. 打开该插件设置页：
   - 复制 **API Key**
   - 确认已启用 **Enable Non-encrypted (HTTP) Server**（默认端口 `27123`）
3. 点击扩展图标 → 右上角齿轮进入设置：
   - 保存方式选 **Local REST API**
   - 填入 API Key，协议选 `http`，主机 `127.0.0.1`，端口 `27123`
   - 点击 **测试连接**，提示「连接成功」即可
4. 设置目标文件夹（默认 `Clips`）和默认标签

保存时扩展会调用：

```
PUT  http://127.0.0.1:27123/vault/<文件夹>/<日期>/<文件名>.md   # 新建/覆盖
POST http://127.0.0.1:27123/vault/<文件夹>/<日期>/<文件名>.md   # 追加模式
Authorization: Bearer <API Key>
```

**注意**：Obsidian 需要保持运行；请使用 `http` 的 27123 端口，因为 Chrome 扩展无法直接信任 Obsidian 自签的 HTTPS 证书。

## 配置方式 B：`obsidian://` 协议（免安装插件）

1. 设置中将保存方式切换为 **obsidian:// 协议**
2. 填写 Vault 名称（留空则使用最近打开的 Vault）
3. 通过工具栏弹窗保存时，扩展会把生成的 Markdown 写入剪贴板，再打开
   `obsidian://new?vault=...&file=...&clipboard=true`，由 Obsidian 创建笔记
4. 通过右键菜单 / 快捷键走的是 `content=` 内联参数，有长度限制（约 6000 字符 URL）；
   长文请用弹窗或改用 Local REST API 模式
5. 首次保存时 Chrome 会弹出「要打开 Obsidian 吗？」确认框：点击「打开 Obsidian」即可；
   建议勾选「始终允许 chrome-extension://… 在关联的应用中打开此类链接」，以后就不会再询问。
   弹窗不会自动关闭，避免确认框还没点击就消失。

---

## 使用

| 入口 | 说明 |
| --- | --- |
| 点击工具栏图标 | 打开弹窗，预览正文，修改文件名/文件夹/标签后保存 |
| 右键 → 保存此页面到 Obsidian | 直接按默认设置保存整页 |
| 右键 → 保存选中文字到 Obsidian | 仅保存选中的文字及其来源 |
| `Alt+Shift+O`（可在 `chrome://extensions/shortcuts` 修改） | 直接保存当前页面 |

弹窗里的「复制 Markdown」按钮会把带 Frontmatter 的完整笔记复制到剪贴板，方便手动粘贴。

## 生成的笔记示例

```markdown
---
title: "测试文章标题"
source: "https://example.com/posts/demo.html"
author: "张三"
published: "2025-03-08T10:00:00+08:00"
created: "2026-12-22T13:54:31.254Z"
tags:
  - "reading"
  - "web"
---

# 测试文章标题

> 来源：[示例站点](https://example.com/posts/demo.html) · 作者：张三 · 发布：2025-03-08T10:00:00+08:00

## 选中内容

> 用户选中的文字……

## 正文

……（Markdown 正文）
```

## 设置项

| 设置 | 默认值 | 说明 |
| --- | --- | --- |
| 保存方式 | Local REST API | `rest` 或 `uri` |
| 协议 / 主机 / 端口 | `http` / `127.0.0.1` / `27123` | Local REST API 地址 |
| API Key | — | Local REST API 插件提供 |
| Vault 名称 | 留空 | 仅 URI 模式使用 |
| 目标文件夹 | `Clips` | 相对 Vault 根目录，自动创建 |
| 按日期建子目录 | 开 | 笔记存到 `<目标文件夹>/YYYY-MM-DD/`（如 `Clips/2026-12-31/笔记.md`），关闭则直接存在目标文件夹下 |
| 附件目录 | `Clips/_attachments` | 下载图片的保存位置，相对 Vault 根目录，留空表示根目录；按保存当天日期建子目录（`YYYY-MM-DD/`） |
| 下载图片到本地 | 开 | REST 模式下把正文图片下载到附件目录并改写为相对路径；URI 模式固定保留原链接 |
| 默认标签 | 空 | 空格 / 逗号分隔 |
| 文件名日期前缀 | 关 | 文件名前加 `YYYY-MM-DD-` |
| 追加模式 | 关 | 同名笔记末尾追加（仅 REST） |
| 保存后打开笔记 | 关 | 保存后调用 `obsidian://open` |
| Frontmatter | 开 | 写入 YAML 元数据 |
| 一级标题 | 开 | 正文顶部写入 `# 标题` |
| 来源信息行 | 开 | 来源链接、作者、发布时间 |
| 自动附带选中内容 | 开 | 页面有选区时一并保存 |
| 默认仅保存选中内容 | 关 | 页面有选区时只保存选区 |

## 目录结构

```
obsidian-clipper/
├── manifest.json        # MV3 清单
├── background.js        # Service Worker：模板渲染、REST/URI 保存、右键菜单、快捷键
├── popup.html/.css/.js  # 工具栏弹窗：提取、预览、编辑字段、保存
├── options.html/.css/.js# 设置页：两种模式配置、测试连接
├── lib/
│   ├── markdown.js      # HTML → Markdown 转换器（无依赖）
│   └── extract.js       # 正文抽取（Readability 精简版）+ 元数据收集
├── icons/               # 16/32/48/128 PNG 图标
├── tools/make-icons.js  # 图标生成脚本
└── test/                # 本地测试（不参与运行）
```

## 开发与测试

```bash
node tools/make-icons.js     # 重新生成图标
node test/render-test.js     # 模板渲染 / REST PUT / POST 追加 / URI 编码 / 图片本地化（下载、哈希命名、失败回退）逻辑测试
node test/e2e.js             # 真实 Chromium 加载扩展的端到端测试（可用 E2E_CHROME 指定本机 Chromium）
```

端到端测试使用 Playwright 自带的 Chromium（`chrome://` 官方 Chrome 137+ 已移除 `--load-extension` 支持，扩展需要从扩展页面加载或使用 Chromium）。

## 常见问题

- **测试连接失败 / 网络错误**：确认 Obsidian 正在运行、Local REST API 插件已启用、HTTP 端口 27123 已开启，且地址端口填写一致。
- **HTTP 401**：API Key 填错，重新从插件设置页复制。
- **提示页面不支持**：`chrome://`、Chrome 应用商店等受限页面无法注入脚本，请切换到普通网页。
- **文件名里的非法字符**：`\ / : * ? " < > | # ^ [ ]` 会被替换为空格，过长会被截断到 100 字符。
- **图片**：REST 模式默认会把正文图片下载到「附件目录」（默认 `Clips/_attachments`），按保存当天日期建子目录（`YYYY-MM-DD/`），文件名取内容 SHA-256 前 12 位 + 扩展名（如 `2026-12-23/ebf4f635a17d.png`），同名图片自动去重，笔记里写成从当前笔记出发的相对路径（如 `Clips/Web/2026-12-23/xxx.md` → `../../_attachments/2026-12-23/ebf4f635a17d.png`）。单张上限 10MB、超时 10s；防盗链 / 需登录 / 404 / `blob:` 图片会保留原 URL 并在保存结果里统计失败数量。弹窗内的「复制 Markdown」和 `obsidian://` 模式不会下载图片，仍写原始 URL。
- **单页应用 / 懒加载**：在页面内容加载完成后打开弹窗即可；脚本提取的是当前 DOM 的已渲染内容。
- **「要打开 Obsidian 吗？」确认框一闪而过**：请使用最新版本（弹窗不再自动关闭）；如果勾选了「始终允许」后仍无法唤起 Obsidian，请确认系统里已安装 Obsidian 并至少手动打开过一次。
