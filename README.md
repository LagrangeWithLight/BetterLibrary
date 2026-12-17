# BetterLibrary — 上海海洋大学图书馆增强油猴脚本

![Preview](Preview.webp)

单文件 Tampermonkey / Violentmonkey 用户脚本，改造 `library.shou.edu.cn`：

- **首页**：整页重构为高效仪表盘（顶栏导航 + 四路检索代理 + 数据库目录 + 新闻公告 + 快捷服务），清除 AI 机器人、背景音乐、悬浮锚点、死链"怀念旧版"。右下角"返回原版"可临时恢复原页面。
- **数据库导航页**：删除超星模板残留的他校链接（东北师大 eproxy/试用系统、安大版权公告等），并按内嵌清单补充馆方目录未列的资源（如 ScienceDirect），带公网 / CARSI 访问按钮。

## 设置

两种入口：

- **脚本菜单**：Tampermonkey 图标 → 菜单命令「切换 增强版 ⇄ 原版」「BetterLibrary 设置…」（数据库导航页上选设置会自动跳回首页打开面板）。
- **页内齿轮**：首页顶栏最右侧 ⚙，打开设置面板。

面板选项（存 localStorage，跨标签页共享）：

| 选项 | 默认 | 说明 |
|---|---|---|
| 增强版首页 | 开 | 关闭则使用原页面（右下角仍有"恢复增强版"按钮） |
| 顶栏 FontAwesome 图标 | 关 | 开启后从 cdnjs 加载 Font Awesome 6，顶栏菜单项显示图标 |

## 安装

1. 安装 [Tampermonkey](https://www.tampermonkey.net/)（或 Violentmonkey）。
2. 安装本仓库根目录的 **`BetterLibrary.user.js`**（构建产物，不是 `src/` 下的模板）。
   - Tampermonkey → 实用工具 → 导入从文件选择，或新建脚本后粘贴内容。
3. 访问 `https://library.shou.edu.cn/` 即生效。

## 构建

```bash
node tools/extract-catalog.mjs   # 从超星公开 API 抓取官方目录 → catalog.json
node tools/build.mjs             # 注入 catalog.json + additions.json → BetterLibrary.user.js
```

要求 Node ≥ 18，零依赖。`additions.json` 格式见下文。

运行时脚本会尝试通过 `GM_xmlhttpRequest` 拉取最新目录（3 秒超时）；失败则静默使用内嵌快照，并在目录标题旁显示"快照 YYYY-MM-DD"角标。

## 补充资源清单（additions.json）

手工维护的"已购未列"清单，schema：

```json
{ "name": "...", "url": "...", "lang": "en", "types": ["外文期刊"],
  "carsiSp": "<CARSI SP 登录入口，可省略>", "status": "verified|candidate", "note": "..." }
```

- `status: "verified"`：正常展示，带"补充"徽标。
- `status: "candidate"`：收进"待验证"折叠组，标注待实测。

### candidate 转正流程

1. 校内网络逐个打开 candidate 条目链接，确认机构自动识别 / 全文下载权限。
2. 通过的条目：编辑 `additions.json`，把 `"status": "candidate"` 改为 `"verified"`（可顺带完善 `note`）。
3. `node tools/build.mjs` 重新构建，Tampermonkey 里重装或更新脚本。

CARSI 校外入口说明：有 `carsiSp` 的条目通过 CARSI 统一认证（`ds.carsi.edu.cn`）跳转，机构 IdP 由 CARSI WAYF 按成员列表解析；无 `carsiSp` 的条目校外需连学校 VPN。

## 文件说明

| 路径 | 作用 |
|---|---|
| `src/betterlibrary.user.js` | 脚本源码 |
| `tools/extract-catalog.mjs` | 官方目录抓取器 |
| `tools/build.mjs` | 构建脚本 |

构建产物 `BetterLibrary.user.js` 本地生成后安装。

## 已知限制

- 补充行不参与数据库导航页原站的搜索/筛选（不改动原站 JS）。
- 首页搜索代理依赖原站 `#grid1` 组件；若超星改版导致代理失效，脚本自动降级为硬编码检索地址。失效时只需修改 `src/betterlibrary.user.js` 顶部的 `SELECTORS` 表。