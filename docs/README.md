# 文档导航

这套文档回答三个问题：做到哪了、为什么这么做、踩过什么坑。读之前先看分层表，写之前先看落位规则。

## 一、分层

一个文件只回答一个问题。

| 层 | 文件 | 回答什么 | 什么时候读 |
|---|---|---|---|
| 方法 | [learning-protocol.md](learning-protocol.md) | 怎么学、怎么验证、怎么记 | 开新阶段前 |
| 状态 | [knowledge-map.md](knowledge-map.md) | 学到哪了、哪里薄弱、还欠什么 | 每次开工和复习 |
| 决策 | [decisions.md](decisions.md) | 为什么这么选、否决了什么 | 改架构前和面试前 |
| 实现 | [architecture.md](architecture.md) | 当时怎么实现、阶段复盘、演进路线 | 接手代码和复盘 |
| 证据 | [bug-lab.md](bug-lab.md) | 出过什么故障、根因和防御 | 遇到同类问题 |
| 证据 | [performance.md](performance.md) | 性能数字、假设是否成立 | 做优化前后 |
| 规范 | [tool-contract.md](tool-contract.md) | 当前生效的工具契约 | 加新工具前 |
| 复习 | [review-mindmap.md](review-mindmap.md) | 20 个决策和关键事实的四格速记 | 面试和阶段收口 |
| 迁移 | [monorepo-migration.md](monorepo-migration.md) | monorepo、下载站和发布流水线的设计与执行记录 | 迁移验收和回填 ADR 时 |

两条边界：

- 决策与实现分开。`decisions.md` 写为什么，`architecture.md` 写当时怎么做的和复盘。同一个主题可以同时出现，两份文件承担不同职责。
- 规范与历史分开。`tool-contract.md` 只写当前契约，过时内容直接删除。历史保留在 ADR 和历史记录中。

## 二、阅读路径

第一次进入项目：

1. 阅读本文件。
2. 阅读 `learning-protocol.md`。
3. 阅读 `knowledge-map.md` 的阶段进度。
4. 阅读 `architecture.md` 的阶段 1 复盘。
5. 阅读 `tool-contract.md` 的当前工具契约。

面试前 30 分钟：

1. 通读 `review-mindmap.md` 的决策和事实卡。
2. 阅读 `decisions.md` 中标记为待复核或警告的条目。
3. 从 `bug-lab.md` 速查表选 3 个案例。

遇到新 Bug：

1. 在 `bug-lab.md` 速查表中按 ID 搜索。
2. 查看 `knowledge-map.md` 的薄弱点。
3. 结案后按 `bug-lab.md` 文末模板追加记录。

## 三、当前状态

状态日期：2026-12-17。

- 学习阶段 1 至 8 已完成。阶段 8 覆盖 git-proxy、pnpm monorepo、下载站和发布流水线。主动留白包括阶段 3 的 globalShortcut 和应用菜单、阶段 6-5 的自动化测试，详见 `knowledge-map.md`。
- 桌面应用版本为 `0.3.0`，包含 5 个工具：`json-formatter`、`base64`、`big-base64`、`system-info`、`git-proxy`。
- 仓库已迁移为 pnpm monorepo，包含 `apps/desktop` 和 `apps/site`。根 `package.json` 固定使用 `pnpm@12.21.0`。
- 下载站使用 React 18、Vite 5 和 Tailwind CSS 4。发布流水线包含 `ci.yml`、`release.yml` 和 `site.yml`。
- 迁移改动已在工作区执行，尚未提交。迁移方案和验收记录见 `monorepo-migration.md`。
- 路径约定：迁移前文档中的 `src/`、`electron/`、`shared/` 现在位于 `apps/desktop/` 下。历史文档为保留当时语境没有逐处改写。`architecture.md` 和 `learning-protocol.md` 保留迁移前历史语境。
- ADR 编号连续，范围为 ADR-001 至 ADR-014。`review-mindmap.md` 当前覆盖 D1 至 D20。

## 四、落位规则

写之前先判断内容属于哪一层。

| 你写的是 | 放这里 |
|---|---|
| 学习方法、验证方式、AI 边界 | `learning-protocol.md` |
| 某个知识点到哪一级了、哪里薄弱 | `knowledge-map.md` |
| 一个不可逆的技术取舍 | `decisions.md`，追加 ADR |
| 某阶段的实现过程与复盘 | `architecture.md` |
| 一次故障或一次性能实验 | `bug-lab.md` 或 `performance.md` |
| 当前接口和权限长什么样 | `tool-contract.md` |
| 迁移、下载站或发布设计 | `monorepo-migration.md` |

三条硬规则：

1. 一个事实只写一处，其他地方用链接。
2. ADR 只追加，不改写。推翻旧决策时写新 ADR 并标注 `Supersede`。
3. 性能结论必须带测量环境。感知优化不能写成耗时优化。

## 五、维护节奏

| 时机 | 动作 |
|---|---|
| 每个功能完成 | 更新 `knowledge-map.md`，并在 `architecture.md` 补复盘 |
| 每个非平凡 Bug | 在 `bug-lab.md` 追加记录，先写现象，结案补根因 |
| 每个不可逆选择 | 在 `decisions.md` 追加 ADR |
| 每阶段收口 | 更新 `review-mindmap.md`，清理待检验项 |

## 六、目录

```
docs/
├── README.md                  # 本文件
├── learning-protocol.md       # 方法
├── knowledge-map.md           # 状态
├── decisions.md               # 决策，ADR 唯一编号源
├── architecture.md            # 阶段实现与复盘
├── tool-contract.md           # 当前契约
├── bug-lab.md                 # 故障证据
├── performance.md             # 性能证据
├── review-mindmap.md          # 复习
├── monorepo-migration.md      # 迁移、站点与发布设计
└── assets/
    ├── electron-knowledge-map.html
    └── review-mindmap-stage1-5.html
```

`assets/` 只放可视化导出和原始材料。结论写回 Markdown。

## 七、与 ai-learning-workflow 的对应

- `learning-progress.md` 的职责由 `knowledge-map.md` 承担，不另建第二份进度文件。
- 原始材料，包括网页、截图和导出图，放入 `assets/`。可复用的结论写入上述分层文件。
- 结果写回优先于聊天记录。对话结束前，把结论写入对应文件。
