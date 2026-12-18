# 迁移设计：pnpm monorepo + 下载站 + GitHub 发布

> **层**：规划层 —— 迁移方案、发布流水线与验收清单。
> **维护**：执行中发现的取舍回填为 ADR；本文件保留「为什么这样做 + 怎么验收」。
> **状态**：已在工作区执行（`apps/desktop` 0.3.0 + `apps/site` 已就位，旧根路径已删除；pnpm `12.21.0`），**尚未提交**。
> 适用版本：desktop v0.3.0 起
> 已拍板的前提：仓库 public；Windows + macOS 都发；暂不签名；下载站用 React + Tailwind；带产品介绍与截图

---

## 0. TL;DR

1. 把现有应用整体搬进 `apps/desktop/`，新增 `apps/site/`；**先不抽 `packages/*`**（下载站不消费桌面端代码，抽了只会多一层构建）。
2. 发布改为 **tag 触发 → 矩阵构建 → 统一建 Release → 生成 `download-manifest.json` → 部署 Pages**，一条流水线走完。
3. 下载站**不在运行时调 GitHub API**，读同源的 `download-manifest.json`；manifest 由 CI 从产物生成，避免限流、避免跨域不确定性。
4. `electron-updater` 从 generic/localhost 切到 GitHub provider，`dev-app-update.yml` 必须同步改——这是本仓库踩过的“dev 能测、打包失效”那类坑。
5. **无签名带来两个硬约束**：macOS 用户首次启动会被 Gatekeeper 拦；macOS 的自动更新在未签名状态下不可用。Windows 的 NSIS 自动更新不受影响。

---

## 1. 目标形态

```
electron-toolbox-learning/
├── apps/
│   ├── desktop/                    # 现有 Electron 应用（整体搬过来，内部相对路径不变）
│   │   ├── electron/               # main / preload / logger / updater / git-proxy.ts / base64-worker.ts
│   │   ├── src/                    # React renderer
│   │   ├── shared/                 # tool-manifest / theme / git-proxy 契约
│   │   ├── scripts/                # check-code-split.mjs / dev-update-server.mjs
│   │   ├── build/                  # icon.png（当前 Windows 与 macOS 共用）
│   │   ├── index.html
│   │   ├── vite.config.ts
│   │   ├── tsconfig.json
│   │   ├── tsconfig.node.json
│   │   ├── dev-app-update.yml
│   │   ├── electron-builder.yml    # 从 package.json 的 build 字段抽出
│   │   └── package.json            # toolbox-desktop
│   └── site/                       # 下载站（React + Tailwind）
│       ├── src/
│       │   ├── main.tsx
│       │   ├── App.tsx
│       │   ├── styles.css          # @import "tailwindcss"
│       │   ├── lib/dev-manifest.ts # dev 回退清单
│       │   ├── lib/manifest.ts     # 读取 + 校验 download-manifest.json
│       │   └── assets/shots/       # 产品截图（当前只有一张 hero.png）
│       ├── public/
│       ├── index.html
│       ├── vite.config.ts          # base 走 VITE_BASE
│       └── package.json            # toolbox-site
├── docs/                           # 保持根目录
├── scripts/
│   └── make-manifest.mjs           # 从产物生成 download-manifest.json
├── .github/workflows/
│   ├── ci.yml                      # PR：typecheck + 双端 build（不发布）
│   ├── release.yml                 # tag v*：构建 → Release → manifest → 部署 Pages
│   └── site.yml                    # 只改站点时：取最新 manifest → 重新部署
├── package.json                    # 私有 workspace 根，只放脚本
├── pnpm-workspace.yaml
├── pnpm-lock.yaml                  # 必须提交
└── .npmrc
```

**为什么先不建 `packages/`**

现在 `shared/` 只被 Main 和 Renderer 消费，下载站不需要它。抽包的前提是“出现第二个消费者”，否则只是把相对 import 换成包名、把构建链拉长，没有收益。等以后站点要复用工具清单或主题 token，再开 `packages/shared`。

---

## 2. 迁移映射

| 现在 | 迁移后 | 说明 |
|---|---|---|
| `electron/` | `apps/desktop/electron/` | 整体搬，`../shared/...` 相对路径不变 |
| `src/` | `apps/desktop/src/` | 同上 |
| `shared/` | `apps/desktop/shared/` | 同上 |
| `scripts/check-code-split.mjs` | `apps/desktop/scripts/` | 脚本按 cwd 读 `shared/tool-manifest.ts`，包内运行不受影响 |
| `build/` | `apps/desktop/build/` | 当前只有 `icon.png`，Windows 与 macOS 共用；没有 `icon.ico` / `icon.icns` |
| `index.html` / `vite.config.ts` / `tsconfig*.json` / `dev-app-update.yml` | `apps/desktop/` | 跟随应用 |
| 根 `package.json` 的依赖与 scripts | `apps/desktop/package.json` | 根只留 workspace 脚本 |
| 根 `package.json` 的 `build` 字段 | `apps/desktop/electron-builder.yml` | 见 §5 |
| `directories.output: "../release"` | `directories.output: "release"` | 现在产物写在仓库外；也不能用 `dist`（会和 Vite 渲染产物混在一起） |
| `docs/` | `docs/` | 不动 |

应用内部**一行 import 都不用改**，因为 `electron/`、`src/`、`shared/` 是一起搬的。这是把“搬迁”和“重构”分开的关键。

---

## 3. 三个必须先接受的硬约束

### 3.1 macOS 不签名 = 能发，但有代价

- 首次启动：用户会看到“无法验证开发者”，需要右键打开，或在“系统设置 → 隐私与安全性”里点“仍要打开”。站点必须写清楚，否则一半用户会以为包坏了。
- **自动更新不可用**：`electron-updater` 在 macOS 上走 Squirrel.Mac，它会校验新旧应用的代码签名；未签名时更新会失败。Windows 的 NSIS 没有这个限制。
- Apple Silicon 额外风险：arm64 应用至少要 **ad-hoc 签名**（`codesign --force --deep --sign -`）才可能启动。electron-builder 在无证书时的默认行为必须用真机验证，不能只看文档。

**对策**：Phase 4 里把 macOS 的“检查更新”改成“打开下载页”，把自动更新留给以后有签名的时候。结构上不用改，只是加一个 `process.platform === "darwin"` 分支。

### 3.2 public 仓库 = 资产永久公开

Release 里的安装包、旧版本、源码全部公开。这对工具类项目是好事（可信、可校验），但要接受：**下架的版本仍然能被直接 URL 访问**。如果以后有商业版本，需要另设私有分发通道。

### 3.3 CI 不能再走 npmmirror

`.npmrc` 里的 `registry=https://registry.npmmirror.com/` 是为国内网络优化的；GitHub runner 在海外，走镜像反而慢、可能 404，`ELECTRON_MIRROR` 同理。CI 里必须显式覆盖为官方源，本地保留镜像。

---

## 4. 发布流水线

```
push tag v0.3.0
   │
   ├─ verify      校验 tag 与 apps/desktop/package.json 的 version 一致
   │              pnpm install --frozen-lockfile
   │              pnpm --filter toolbox-desktop build
   │              pnpm --filter toolbox-site build
   │
   ├─ build-win   windows-latest : electron-builder --win --publish never
   │              → 上传 dist-win artifact
   ├─ build-mac   macos-14       : electron-builder --mac --arm64 --x64 --publish never
   │              → 上传 dist-mac artifact
   │
   ├─ release     下载 dist-win / dist-mac 合并到 artifacts
   │              生成 download-manifest.json
   │              gh release create "$REL_TAG" --generate-notes || true
   │              上传安装包 + yml + blockmap + manifest
   │              上传 manifest artifact
   │
   └─ site        下载 manifest artifact 到 apps/site/public
                  pnpm --filter toolbox-site build
                  upload-pages-artifact → deploy-pages
```

| Job | Runner | 关键动作 | 失败会影响 |
|---|---|---|---|
| verify | ubuntu-latest | tag == `v${version}`；`pnpm install --frozen-lockfile`；双端 build | 全部 |
| build-win | windows-latest | `--win --publish never`，上传 `dist-win` | release |
| build-mac | macos-14 | `--mac --arm64 --x64 --publish never`，上传 `dist-mac` | release |
| release | ubuntu-latest | 合并产物、生成 manifest、建 Release、上传资产与 manifest | site |
| site | ubuntu-latest | 用 manifest 构建并部署 Pages | 下载页 |

注意：

- **矩阵里不要各自发布**。两个 runner 同时 `gh release create` 会打架；统一 `--publish never`，最后由 release job 一次建、一次传。
- `latest.yml` / `latest-mac.yml` / `*.blockmap` **必须一起上传**，否则 electron-updater 找不到更新元数据。
- `release.yml` 和 `site.yml` 都用 `concurrency: group: pages`，避免两个 Pages 部署互相覆盖。
- 仓库设置里一次性把 Pages 的 Source 改成 **GitHub Actions**。
---

## 5. 关键配置

### 5.1 `apps/desktop/electron-builder.yml`

```yaml
appId: com.electron.toolbox
productName: ElectronToolbox

directories:
  # 不能与 Vite 的 dist 冲突,否则安装包会和 index.html 混在一起
  output: release
  buildResources: build

files:
  - dist/**
  - dist-electron/**

# electron-updater 用它生成 resources/app-update.yml
publish:
  provider: github
  owner: jacket-sikaha
  repo: electron-toolbox-learning
  releaseType: release

win:
  target:
    - target: nsis
      arch: [x64]
  icon: build/icon.png
  artifactName: ${productName}-${version}-win-${arch}-setup.${ext}

nsis:
  oneClick: false
  allowToChangeInstallationDirectory: true
  createDesktopShortcut: true
  createStartMenuShortcut: true
  artifactName: ${productName}-${version}-win-${arch}-setup.${ext}

mac:
  target:
    - target: dmg
      arch: [arm64, x64]
    - target: zip          # 自动更新需要 zip，dmg 不够
      arch: [arm64, x64]
  icon: build/icon.png
  category: public.app-category.developer-tools
  identity: null           # 明确不签名；后续有证书时改这里
  hardenedRuntime: false
  gatekeeperAssess: false
  artifactName: ${productName}-${version}-mac-${arch}.${ext}

dmg:
  artifactName: ${productName}-${version}-mac-${arch}.${ext}
```

`artifactName` 里显式写 `win` / `mac` / `${arch}`，是为了让 `make-manifest.mjs` 能稳定解析平台与架构，而不是去猜 electron-builder 的默认命名。当前没有 `icon.ico` / `icon.icns`，Windows 与 macOS 都使用 `build/icon.png`。

### 5.2 更新源（三处必须同构）

1. `electron-builder.yml` 的 `publish`（打包时写进 `app-update.yml`）
2. `apps/desktop/dev-app-update.yml`（dev 模式）
3. `electron/updater.ts` 的 dev 分支

`dev-app-update.yml` 改成：

```yaml
provider: github
owner: jacket-sikaha
repo: electron-toolbox-learning
updaterCacheDirName: toolbox-desktop-updater
```

`updater.ts` 里删掉写死的 `setFeedURL({ provider: "generic", url: "http://127.0.0.1:8080/updates/" })`，只保留：

```ts
if (!app.isPackaged) {
  autoUpdater.forceDevUpdateConfig = true;
  log.info("[updater] dev 更新源来自 dev-app-update.yml (github)");
}
```

再加一个平台分支：

```ts
// 未签名的 macOS 无法走 Squirrel 自动更新，直接引导到下载页
if (process.platform === "darwin") {
  shell.openExternal("https://github.com/jacket-sikaha/electron-toolbox-learning/releases/latest");
  return;
}
```

### 5.3 根 `package.json`

```json
{
  "name": "electron-toolbox",
  "private": true,
  "packageManager": "pnpm@12.21.0",
  "engines": { "node": ">=20", "pnpm": ">=12" },
  "scripts": {
    "dev": "pnpm --filter toolbox-desktop dev",
    "dev:site": "pnpm --filter toolbox-site dev",
    "build": "pnpm -r build",
    "build:desktop": "pnpm --filter toolbox-desktop build",
    "build:site": "pnpm --filter toolbox-site build",
    "typecheck": "pnpm -r typecheck",
    "pack:win": "pnpm --filter toolbox-desktop pack:win",
    "pack:mac": "pnpm --filter toolbox-desktop pack:mac",
    "make-manifest": "node scripts/make-manifest.mjs"
  }
}
```

### 5.4 `pnpm-workspace.yaml`

```yaml
packages:
  - "apps/*"

catalog:
  react: ^18.2.0
  react-dom: ^18.2.0
  "@types/react": ^18.2.0
  "@types/react-dom": ^18.2.0
  "@vitejs/plugin-react": ^4.2.1
  typescript: ^5.9.3
  vite: ^5.4.21

allowBuilds:
  electron: true
  electron-winstaller: true
  esbuild: false
```

**删掉 `lockfile: false`**。没有锁文件就没有可复现的 CI——这是迁移里最容易被忽略、但后果最直接的一项。

`catalog` 是落地时补的：两端共用的 react / vite / typescript 版本只写一处，package.json 用 `catalog:` 引用，避免两个 app 各改各的。

### 5.5 `.npmrc`

```ini
# pnpm 12 下唯一稳定生效的是 registry。
# electron 镜像必须走用户级环境变量（pnpm 11+ 不注入 npm_config_*）。
registry=https://registry.npmmirror.com/

# 打包布局：计划里启用 hoisted，当前实际未启用（未改动 node_modules 布局）。
# 发版前用 electron-builder --dir + asar 抽查依赖是否齐全；
# 若缺失，再打开下面这行并重新安装。
# node-linker=hoisted
```

CI 里用环境变量覆盖，不改文件：

```yaml
env:
  NPM_CONFIG_REGISTRY: https://registry.npmjs.org/
```

workflow 使用 Node 22、pnpm `12.21.0` 和 `--frozen-lockfile`；本地 `.npmrc` 仍保留 npmmirror。

`node-linker=hoisted` 不是绝对的——如果保持默认布局也能正常打包，可以去掉；但要在 Phase 1 用 `asar` 内容抽查验证一次。

**落地验证（2026-12-04）**：默认 pnpm 布局下 `electron-builder --dir` 成功，`app.asar` 内已确认包含
`electron-log` / `electron-updater` / `react` / `react-dom`，因此当前**不启用** `node-linker=hoisted`。

同日 `--win`（NSIS）在本机失败：electron-builder 编译出的未签名 NSIS stub 被 **360 安全卫士**拦截
（进程被终止/挂起，Defender 无记录）。这是环境问题，不是配置问题：仓库配置无需改，本地打包前把
`apps/desktop/release` 加入 360 白名单（或退出 360）即可；CI 的 windows-latest 仍需跑一次 release 验证。

---

## 6. 下载页数据契约

### 6.1 `download-manifest.json`

```json
{
  "schema": 1,
  "version": "0.3.0",
  "tag": "v0.3.0",
  "publishedAt": "2026-12-05T02:11:00Z",
  "releaseUrl": "https://github.com/jacket-sikaha/electron-toolbox-learning/releases/tag/v0.3.0",
  "assets": [
    {
      "platform": "windows",
      "arch": "x64",
      "kind": "installer",
      "file": "ElectronToolbox-0.3.0-win-x64-setup.exe",
      "url": "https://github.com/jacket-sikaha/electron-toolbox-learning/releases/download/v0.3.0/ElectronToolbox-0.3.0-win-x64-setup.exe",
      "size": 81234567,
      "sha256": "…"
    },
    {
      "platform": "macos",
      "arch": "arm64",
      "kind": "dmg",
      "file": "ElectronToolbox-0.3.0-mac-arm64.dmg",
      "url": "https://github.com/jacket-sikaha/electron-toolbox-learning/releases/download/v0.3.0/ElectronToolbox-0.3.0-mac-arm64.dmg",
      "size": 92345678,
      "sha256": "…"
    },
    {
      "platform": "macos",
      "arch": "x64",
      "kind": "dmg",
      "file": "ElectronToolbox-0.3.0-mac-x64.dmg",
      "url": "…",
      "size": 0,
      "sha256": "…"
    }
  ]
}
```

### 6.2 生成与消费

- `scripts/make-manifest.mjs`：读产物目录 + `--version/--tag/--repo`，按 `artifactName` 规则解析 `platform/arch/kind`，算 SHA256，写 JSON。跳过 `.blockmap` 和 `.yml`。
- CI 把 manifest 放到 `apps/site/public/download-manifest.json`，随站点一起构建，**同源读取**。
- 页面只请求 `/download-manifest.json`；404 时显示“暂无发布清单”，并给 Release 页链接。
- 站点部署不依赖 GitHub API，因此不会被 60 次/小时的匿名限流影响，也不会受跨域重定向的影响。

### 6.3 为什么不用运行时 GitHub API

看起来更“实时”，但代价是：匿名限流、共享出口 IP 被限、跨域重定向的不确定性、以及页面对 GitHub 可用性的强依赖。对一个“一年发几次版”的桌面工具，CI 生成 manifest 的确定性更值钱。

---

## 7. 下载页技术形态

- Vite + React 18 + TypeScript + **Tailwind v4**（`@tailwindcss/vite` 插件，`@import "tailwindcss"`，用 `@theme` 定义 token；不需要 `tailwind.config.js`）。
- 单页，不引路由。锚点跳转足够。
- 视觉沿用桌面端的身份：石墨底、等宽字体做数据、琥珀色只做“动作/信号”。这样下载页和产品是同一个东西，而不是一张通用落地页。
- `base` 走环境变量：本地 `/`，CI 用 `/${repo}/`（项目页），以后绑自定义域名再改成 `/`。

页面结构（全部在 `apps/site/src/App.tsx` 内，没有单独的 `components/` 目录）：

```
┌───────────────────────────────────────────────┐
│ nav: 产品名(链 #top) · 下载 · 工具 · 安装 · GitHub │
├───────────────────────────────────────────────┤
│ HERO                                           │
│  左：小标题 Windows · macOS — v0.3.0           │
│      标题「一个常驻托盘的本地工具箱」           │
│      一句话说明 + 下载按钮                     │
│  右：hero.png（Git 代理工具界面）               │
├───────────────────────────────────────────────┤
│ 下载区 #download                               │
│  Windows x64 安装包                            │
│  macOS Apple Silicon / Intel                   │
│  文件名 · 大小 · SHA256 复制 · 下载按钮         │
│  manifest 缺失时提示「暂无发布清单」并链 Releases│
├───────────────────────────────────────────────┤
│ 工具区 #tools                                  │
│  五个工具卡 + 「下一个工具」占位卡              │
├───────────────────────────────────────────────┤
│ 能力区：LOCAL · REGISTRY · TRAY                │
├───────────────────────────────────────────────┤
│ 安装说明 #install                              │
│  Windows NSIS · macOS 未签名                   │
├───────────────────────────────────────────────┤
│ 页脚：版本 · 源码 · Releases · 回到顶部         │
└───────────────────────────────────────────────┘
```

**系统检测**：`detectOs()` 只用 `navigator.userAgent` 正则判断 Windows / macOS，不用 `navigator.userAgentData`；macOS 不猜架构，直接给 `Apple Silicon` 和 `Intel` 两个按钮。Hero 的主按钮按系统切换，另一平台的入口保留在次按钮。

**截图现状**：当前只有 `assets/shots/hero.png` 一张，展示 Git 代理工具界面；页面组件都在 `App.tsx` 内，`lib/manifest.ts` 读取清单，`lib/dev-manifest.ts` 只在 dev 清单缺失时回退。
---

## 8. 分阶段执行

以下为迁移执行计划；当前工作区已按此迁移，尚未提交，CI 尚未验证。

| 阶段 | 内容 | 退出条件（可验证） |
|---|---|---|
| **0. 准备**（0.5d） | 开分支；提交 `pnpm-lock.yaml`；移除 `lockfile:false`；确认 CI 源可用 | `pnpm install --frozen-lockfile` 在官方源下成功 |
| **1. 搬迁**（1d） | `git mv` 到 `apps/desktop`；拆根 package.json；`output` 改 `release`；补图标 | `pnpm --filter toolbox-desktop dev` 能起；`build` 通过；手动冒烟托盘/更新/git 代理三项 |
| **2. 站点骨架**（1.5d） | `apps/site` 初始化；Tailwind v4；用假 manifest 跑通页面；补截图 | 本地打开正常；`build` + `preview` 在子路径下资源不 404 |
| **3. 流水线**（1d） | `electron-builder.yml`；三个 workflow；先用 `workflow_dispatch` + `v0.3.0-rc.1` 试跑 | Release 上 exe/dmg/zip/yml/blockmap/manifest 齐全；Pages 可下载；`latest.yml` 的 URL 指向 GitHub |
| **4. 更新源**（0.5d + 真机） | 三处同构改 github；mac 分支跳下载页；0.3.0 → 0.3.1 真升级 | Windows 自动升级成功；mac 点检查更新打开下载页 |
| **5. 收口**（0.5d） | 删旧的 `../release`；补 `.gitignore`；更新 architecture / decisions | 仓库里不再有构建产物；文档与实现一致 |

---

## 9. 风险清单

| 风险 | 影响 | 对策 |
|---|---|---|
| 未签名 arm64 无法启动 | macOS 用户装完打不开 | CI 里加 ad-hoc 签名；真机验证；兜底先发 x64 |
| macOS 自动更新不可用 | 用户停在旧版 | 检查更新改为打开下载页；站点显式写“请手动更新” |
| pnpm 符号链接 + electron-builder | 打包后缺 node_modules | 当前默认布局已验证（`electron-builder --dir` + asar 抽查），若缺失再启用 `node-linker=hoisted` |
| CI 走 npmmirror | 安装慢/失败 | CI 覆盖官方 registry |
| CI 尚未验证 | Release / Pages 流水线没有真实运行记录 | 先用 `workflow_dispatch` + `v0.3.0-rc.1` 试跑；本地 NSIS 曾受 360 拦截，Windows 打包需在 CI 复验 |
| `output: "../release"` | 产物落在仓库外，CI 找不到 | 改 `release` 子目录，并加进 `.gitignore` |
| Pages 子路径 | 资源 404 | `VITE_BASE=/${repo}/`，preview 验证 |
| tag 与 package.json 版本不一致 | Release 版本错乱 | verify job 直接 fail |
| 两个 workflow 同时部署 Pages | 后部署覆盖/失败 | `concurrency: group: pages` |
| 旧版本资产公开 | 无法真正下架 | 接受；未来商业版另开私有通道 |

---

## 10. 这次不做的事（以及为什么）

- **不抽 `packages/shared`**：只有一个消费者，抽包是负收益。
- **不做 macOS universal 包**：体积接近翻倍，两个 arch 分开发更省带宽。
- **不做运行时 GitHub API**：限流与跨域不确定性，换不来多少实时性。
- **不引路由/SSR**：单页静态站，Vite 足够；SSR 会让 Pages 部署复杂一个量级。
- **不现在买证书**：结构上留好口子（`identity`、secrets），以后加签名只改配置，不改架构。

