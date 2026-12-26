# 异世界增量物语（Isekaicremental）简体中文汉化版

> **在线试玩（GitHub Pages）**：<https://linlei0102.github.io/isekaicremental-zh/>
> 原作名称：**Isekaicremental**（v0.2.0）
> 上游页面：<https://html-classic.itch.zone/html/21705617/index.html?v=1797852429>
> 原作作者与许可：见游戏内「菜单 → 致谢（Credits）」；图标来自 [game-icons.net](https://game-icons.net)，采用 [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) 许可，具体作者署名见 `data/credits.js` 与游戏内致谢页。

## 原作简介（依据原版内容整理）

一款异世界题材的轮回增量游戏：每轮从任务板接取任务，在场景里采集、制作、探索、战斗，收集技能并搭配装备与战术；轮次结束后用「恩惠」购买永久祝福、在工坊合成或回收微尘与技能；还有自动化计划、纪录分段、图鉴、挑战修正、每日任务与惩罚区等系统。进度自动保存在浏览器本地（IndexedDB，localStorage 回退），并支持手动导出/导入存档字符串或文件。

---

# 异世界增量物语 简体中文汉化

## 汉化概览

- 汉化基于：上游 itch.io 页面 `https://html-classic.itch.zone/html/21705617/index.html?v=1797852429`，版本 `0.2.0`（原版无公开 git 仓库，以 2026-12-26 全量镜像为基线）
- 采用路线：**I 内置 i18n 键值翻译**（游戏原生 `js/i18n.js` + `lang/en.js` + `data-i18n` + `content` 按 ID 覆盖），辅以最小补丁把 `TIPS` / `CHANGELOG`、敌人类型与 CSS 伪元素文案纳入语言切换机制
- 中文版入口：`game/index.html`（离线双击即可运行，无需服务器；`lang/zh.js` 共 3,859 条，含开场对话分支、敌人/战斗技能名、敌人类型与光环名全量补译）
- 本仓库：<https://github.com/LinLei0102/isekaicremental-zh>（GitHub Pages 从 `main` 分支根目录部署）
- 原版备份：`orig/`（148 个文件，MD5 清单见 `orig/_manifest.json`）
- 术语表：`docs/术语表.md`；方案：`docs/汉化方案.md`；验收报告：`docs/验收报告.md`

## 运行与构建

```bash
# 直接运行汉化版（推荐，无需任何依赖）
# 双击 game/index.html，或在浏览器打开 file:///.../game/index.html

# 从零重建语言包（需要 Python 3 与 Node.js 22+）
node tools/extract_template.mjs orig
python tools/make_chunks.py
python tools/build_zh.py
python tools/check_terms.py

# 验证与干净重放（需要 Microsoft Edge）
node tools/audit_missing.mjs       # 全量数据层漏译对拍
node tools/verify.mjs              # 11 面板中英切换与残留扫描
node tools/dialogue_repro.mjs      # 开场对话分支复现
node tools/css_label_repro.mjs     # CSS 伪元素标签中英切换
python tools/replay_check.py       # 干净重放
```

## 语言切换

打开游戏 → **菜单 → 设置 → Language**，选择「简体中文」或「English」。默认简体中文；遇到存疑条目可切回英文对照原文，选择会写入存档并在重载后保持。英文模式下所有中文覆盖层不生效，界面逐字等于原版。

## 残局存档（验收用）

- 存档：`save/endgame-0.2.0.json`
- 免安装导入页：`save/import.html`（存档已内联，离线双击可用）
- 用法：双击 `save/import.html` → 点「导入残局存档」→ 点「打开游戏」。导入后处于「轮回间隙」，可直接浏览任务板、祝福、工坊、装备、图鉴、更新日志、致谢等全部后期内容。
- 安全说明：导入页写入本地存档位 `isekaicremental-save`（IndexedDB 亦使用该键），**不会触碰**你在 itch.zone 线上游玩的存档。若已在本地玩过本汉化版，请先在游戏「菜单 → 设置 → Export (copy) / Download as file」备份原档；恢复时在同一设置页点「Import」粘贴备份串即可。
- 导入后默认中文；到「菜单 → 设置 → Language」可切英文对照。

## 存档导出

原版已支持文件导出：菜单 → 设置 →「Download as file」与「Load file」，另有剪贴板 Export/Import。本次未改动存档系统。

## 跟版

1. `python tools/mirror.py orig` 重新抓取上游全量资源并比对 `orig/_manifest.json`
2. `cp orig/* game/` 后重新应用 `docs/汉化方案.md` 第 1 节的 4 个文件改动（或按 `python tools/replay_check.py` 的锚点重放）
3. `node tools/extract_template.mjs orig` + `python tools/make_chunks.py`，与旧模板做键集合 diff
4. 新增 key 由 i18n 原生回退英文，按 `tools/chunks/` 补译后 `python tools/build_zh.py`
5. `python tools/check_terms.py`、`node tools/verify.mjs`、`python tools/replay_check.py` 全绿后发布

## 已知限制

- 窄视口（约 800px 宽）下顶部标题与状态条、窗口标题与侧栏标签的重叠为原版 CSS 既有行为，非汉化引入；宽屏（1280px）显示正常，故未改动 `style.css`。
- 图标内的文字与作者人名为第三方素材/署名，按术语表保留原文。
- `orig/_manifest.json` 中 6 条 404 记录来自镜像脚本把 JS 模板字符串（如 `${SKILLS[id].icon}`）误判为路径，全部 148 个真实资源均无缺失。

## 许可与致谢

- 原作及图标许可见游戏内「菜单 → 致谢」与 `data/credits.js`；本项目不重新分发原作许可之外的内容。
- 汉化不引入新字体，沿用系统字体栈。
