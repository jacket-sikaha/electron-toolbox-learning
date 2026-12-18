# Electron Toolbox

Electron Toolbox 是常驻托盘的桌面工具箱。仓库采用 pnpm monorepo，包含 Electron 桌面应用和 React 下载站。

桌面应用当前提供 5 个工具：

- JSON 格式化与校验
- 文本 Base64 编解码
- 大文件 Base64 转换
- 系统信息查看
- git 代理管理

学习方法论见 [docs/learning-protocol.md](./docs/learning-protocol.md)。

## 学习目标

1. 架构设计：模块边界、数据流、生命周期、扩展方式。
2. 基础知识：进程模型、IPC、生命周期、安全配置。
3. Bug、安全与边界：高频 Bug、内存泄漏、安全风险、生产环境差异。
4. 性能与工程优化：启动、CPU、内存、IPC、打包、日志、发布。

## 项目结构

```
electron-toolbox-learning/
├── apps/
│   ├── desktop/              # Electron 应用
│   │   ├── electron/         # Main、Preload、git-proxy、logger、updater、base64-worker
│   │   ├── src/              # React Renderer 和 5 个工具
│   │   ├── shared/           # 进程间共享的纯数据和纯函数
│   │   ├── build/icon.png    # 桌面应用图标
│   │   ├── electron-builder.yml
│   │   └── dev-app-update.yml
│   └── site/                 # 下载站，使用 React、Vite 和 Tailwind CSS
├── scripts/
│   └── make-manifest.mjs     # 从安装包生成 download-manifest.json
├── .github/workflows/        # ci.yml、release.yml、site.yml
├── docs/                     # 学习与设计文档
├── AGENTS.md
├── pnpm-workspace.yaml
└── package.json
```

## 开发

环境要求：Node.js 20 或更高版本，pnpm 12 或更高版本。根 `package.json` 固定使用 `pnpm@12.21.0`。

```bash
pnpm install
pnpm dev          # 桌面应用，启动 Vite 和 Electron
pnpm dev:site     # 下载站
pnpm typecheck    # 桌面端和站点 TypeScript 检查
```

## 构建与打包

```bash
pnpm build          # 构建桌面端和站点
pnpm build:desktop  # 只构建桌面端
pnpm build:site     # 只构建站点
pnpm pack:win       # 构建 Windows x64 NSIS 安装包，输出到 apps/desktop/release
pnpm pack:mac       # 构建 macOS arm64 和 x64 的 dmg、zip，需要在 macOS 上运行
```

桌面端构建包含 TypeScript 检查、Vite 构建和 `check-code-split` 检查。站点构建输出到 `apps/site/dist`。

## 发布

推送 `v*` tag 会触发 `.github/workflows/release.yml`：

1. 校验 tag 与 `apps/desktop/package.json` 的版本一致。
2. 在 Windows 和 macOS 上构建安装包。
3. 运行 `scripts/make-manifest.mjs`，汇总产物并生成 `download-manifest.json`。
4. 创建或复用 GitHub Release，上传安装包、更新元数据和 `download-manifest.json`。
5. 下载 manifest，构建下载站并部署到 GitHub Pages。

`.github/workflows/site.yml` 在站点相关路径变更或手动触发时，读取最新 Release 的 `download-manifest.json` 并重新部署站点。当前安装包未签名。macOS 自动更新会直接打开 Releases 页面。

详细设计见 [docs/monorepo-migration.md](./docs/monorepo-migration.md)。

## 文档

完整索引、分层说明和阅读路径见 [docs/README.md](./docs/README.md)。

- [Knowledge Map](./docs/knowledge-map.md)：知识点进度。
- [Architecture](./docs/architecture.md)：阶段实现与复盘。
- [Bug Lab](./docs/bug-lab.md)：故障与边界记录。
- [Performance Lab](./docs/performance.md)：性能实验与测量记录。
- [Decisions](./docs/decisions.md)：ADR 决策日志。
- [Tool Contract](./docs/tool-contract.md)：当前工具与权限契约。
- [Review Mindmap](./docs/review-mindmap.md)：决策与事实复习卡。
- [Learning Protocol](./docs/learning-protocol.md)：学习方法论。
- [Monorepo Migration](./docs/monorepo-migration.md)：迁移、下载站和发布设计。
