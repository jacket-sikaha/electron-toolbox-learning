# Architecture Decision Records (ADR)

> **层**：决策层 —— 全项目 ADR 的**唯一编号源**（ADR-001 ~ ADR-014，编号连续）。
> **维护**：出现不可逆取舍时追加；已接受的决策不改写，用新 ADR 标注 Supersede。
> **格式**：背景 → 决策 → 理由 → 后果 → 状态。
> **注意**：architecture.md 里的「设计快照」是当时的实现记录，编号与本文件不通用。

---

## ADR-001: 三进程模型与安全配置(阶段 1)

**状态**:✅ Accepted
**日期**:2026-10-07

### 背景

Electron 应用默认配置下 Renderer 拥有 Node 能力(nodeIntegration:true),会导致任意 XSS 升级为系统级入侵。需要从一开始选择正确的安全姿势。

### 决策

采用 Electron 官方推荐的安全配置:

- `nodeIntegration: false`
- `contextIsolation: true`
- `preload` 必填(即使阶段 1 空实现)
- Main 用 `app.isPackaged` 判断 dev/prod

### 理由

1. Renderer 必须渲染不可信数据,直接拥有 Node = 灾难
2. Preload 是受控桥,即使 Renderer 被攻破,攻击者也只能调白名单 API
3. `app.isPackaged` 不依赖构建工具,dev/prod 语义明确

### 后果

- 阶段 1 任何需要 Node 的功能都必须走 Preload + IPC(阶段 2 引入)
- 工程复杂度略增,但安全姿态从一开始就锁死
- 架构稳定:阶段 2 加文件 IO 时只改 Preload,不动 Main

---

## ADR-002: 项目文档结构(学习沉淀)

**状态**:⚠️ Superseded by ADR-011（2026-12-04）
**日期**:2026-10-07

### 背景

长期学习需要沉淀知识,防止上下文失控(Skill 第 17 条)。需要明确文档结构。

### 决策

建立 `docs/` 目录,包含:

- `learning-protocol.md` —— 学习方法论
- `knowledge-map.md` —— 知识点 checklist + 状态
- `architecture.md` —— 架构决策与演进
- `bug-lab.md` —— Bug 实验室
- `performance.md` —— 性能实验室
- `decisions.md`(本文件)—— ADR 日志

### 理由

- 文档分离:不同类型知识归档到不同文件,避免单文件膨胀
- checklist 可视化:Knowledge Map 进度一目了然
- ADR 风格:每个决策有背景/理由/后果,便于复盘

### 后果

- 每阶段结束需要更新多个文件(成本可控)
- 新增工具/阶段时,文档结构已就位,无需重构

---

## ADR-003:阶段 2 IPC 架构与安全设计

**状态**:✅ Accepted
**日期**:2026-10-08

### 背景

Base64 工具需要读本地文件,Renderer 在安全配置下没有 `fs` / `dialog` 等 Node API,必须通过 IPC 让 Main 干活。需要设计 Preload API 签名和防御策略。

### 决策

1. **方案 2:零入参 API** —— `selectAndReadFile()` 不接收 path,Main 内部 `dialog` 选完直接读
2. **API 合并**:选文件 + 读文件合并为一个原子操作,不暴露 `readFile(path)`
3. **channel 命名**:`tool:select-and-read-file`,`tool:` 前缀分组
4. **handle/invoke 而非 on/send**:双向通信 + Promise,异步友好
5. **纵深防御**:Main 侧加 10MB 文件大小限制(阶段 4 改 Stream)

### 理由

1. **零入参 = 零攻击面**:Renderer 不传 path,无法伪造路径,天然防路径穿越
2. **API 合并减少暴露面**:暴露 `readFile(path)` 会让 path 成为攻击向量
3. **handle/invoke 是 Electron 推荐姿势**:返回 Promise,比 on/send 的回调风格更安全
4. **纵深防御**:即使方案 2 天然安全,Main 仍守文件大小边界,防 OOM

### 后果

- Renderer 拿不到 path,无法自行选择读哪个文件(安全特性,非缺陷)
- 文件大小限制 10MB,大文件需等阶段 4 Stream 改造
- 后续工具增多后,channel 命名的 `tool:` 前缀分组会发挥作用

---

## ADR-004:阶段 3 托盘常驻的生命周期模型

**状态**:✅ Accepted
**日期**:2026-10-08

### 背景

工具从「用完就关」的窗口应用升级为「常驻后台」的桌面应用。需要引入托盘,并重新设计退出语义:用户点窗口的 × 到底意味着什么?

### 决策

1. **窗口 close 拦截**:`win.on('close')` 里 `event.preventDefault()` + `hide()`,不销毁窗口
2. **意图标记**:模块级 `let isQuitting = false`,区分「隐藏」与「真退出」
3. **before-quit 兜底**:`app.on('before-quit')` 里设 `isQuitting = true` + 销毁托盘
4. **window-all-closed 空实现**:托盘应用在窗口全关时什么都不做(保留为策略声明位置)
5. **托盘引用模块级持有**:`let tray: Tray | null = null`,防止 GC 回收
6. **退出入口留在 Main**:托盘菜单回调直接在 Main 内处理,Renderer 只能 `hide` 不能 `quit`

### 理由

1. **托盘应用语义是「常驻」**:关窗口 ≠ 退出应用,必须拦 close(而非 window-all-closed —— 那时窗口已销毁,拦不住)
2. **拦截需要一个开关**:否则「点 × 」和「点退出」都会走同一段拦截逻辑,永远退不掉
3. **退出路径不止一条**(托盘菜单、系统关机、Cmd+Q),单点设置标记不可靠 → before-quit 兜底
4. **GC 会回收无人引用的 Tray**:局部变量在函数执行完后失去引用,图标莫名消失(不是崩溃,极易误判)
5. **最小权限**:退出是破坏性操作,暴露给 Renderer 等于给 XSS 一个拒绝服务的入口

### 后果

- 隐藏的窗口渲染进程常驻内存(约 50-100MB),是「秒开」的代价
- 退出逻辑变复杂,顺序敏感(Bug-002:`app.quit()` 与 `isQuitting = true` 顺序反了会导致僵尸状态)
- 为阶段 5 多窗口场景埋下「窗口策略需要统一管理」的伏笔

---

## ADR-005:阶段 4 大文件处理架构(Stream + Worker)

**状态**:✅ Accepted
**日期**:2026-10-08

### 背景

阶段 2 的 Base64 工具用 `fs.readFile` 一次性读入内存并限制 10MB。要处理大文件,暴露出两个独立瓶颈:**内存**(一次性读入会 OOM)和 **CPU**(编码阻塞主线程导致整个应用冻结)。

### 决策

1. **Stream 分块读**:`createReadStream` + `highWaterMark = 3MB` + `for await` 背压
2. **块大小必须是 3 的倍数**:3145728(Base64 的 3 字节分组语义,见 Bug-003)
3. **Worker 线程编码**:`base64-worker.ts` 作为独立构建 entry,主线程只做调度
4. **Worker 开在 Main**:数据流最短,文件数据不出 Main 进程
5. **进度用单向推送**:`webContents.send` + `ipcRenderer.on`,并做 100ms 节流
6. **订阅契约**:Preload 的 `onXxx` 返回 unsubscribe 函数,组件在 `useEffect` 清理中调用
7. **资源确定性释放**:`finally { await worker.terminate() }`
8. **正确性护栏**:主线程 + Worker 两层 3 倍数断言

### 理由

1. **两个瓶颈需要两个武器**:Stream 解决内存(占用从 O(文件大小) 降到 O(块大小)),Worker 解决 CPU(编码离开主线程)
2. **异步 ≠ 不卡**:异步解决的是「等待」(磁盘 I/O),不解决「计算」。编码是纯 CPU,`await` 它照样占主线程
3. **Main 卡死比 Renderer 卡死严重**:Main 是所有窗口的公共线程,冻结后菜单/托盘/IPC 全部无响应
4. **Worker 开在 Main 是数据流最短的选择**:开在 Renderer 需要跨 IPC 搬运 100MB 两次
5. **invoke 语义承载不了进度**:invoke 是「一次调用一个返回值」,进度是「一次调用多次更新」
6. **Worker 是独立运行单元**:vite-plugin-electron 只构建 entry 列表里明确列出的文件
7. **断言优于注释**:注释会被忽略,断言会在第一次运行时拦住错误(把 Bug-003 变成代码护栏)

### 后果

- 可处理任意大小文件,内存与文件大小解耦;界面全程流畅;进度可视
- 代价:structured clone 的 chunk 拷贝开销;代码复杂度显著上升(Worker 通信、请求-响应配对、进度节流、订阅清理、构建登记)
- 遗留:最终结果仍是完整 Base64 字符串,GB 级文件会在「拼接」这一步重新撑爆内存 → 终极方案是边编码边落盘
- 建立了可复用的「后台任务」模式,阶段 5 的插件化工具可直接套用

---

## ADR-006:阶段 5 插件化扩展架构

**状态**:✅ Accepted
**日期**:2026-10-08

### 背景

阶段 4 结束时,项目有 4 个工具但 [src/App.tsx](../apps/desktop/src/App.tsx) 仍是 if/else 硬编码 —— **每加一个工具要改两处**(侧边栏按钮 + 渲染分支),Main 端每加一个需 Node 能力的工具也要多注册一个 handler。加第 5 个工具改 2 处,加第 50 个还是改 2 处,而 App.tsx 会涨到 300 行。

同时 [electron/preload.ts](../apps/desktop/electron/preload.ts) 把**所有**能力一次性 `exposeInMainWorld` —— 包括 JSON Formatter 这种完全不需要 Node 能力的工具,也能调到 `bigBase64()`。**这违反了最小权限原则。**

**阶段目标**:把「工具」变成可插拔模块,并建立**真正可执行的权限模型**。

### 决策

**1. 采用「编译时注册」(方案 A),不做运行时加载**

工具是项目源码里的模块,通过一个 import 数组注册。**不**实现「扫描本地目录 + 动态 import 加载」。

**2. 注册表采用「单一数据源 + 声明与实现分离」**

```ts
// shared/tool-manifest.ts —— 纯数据,Main 与 Renderer 都能安全 import
export const TOOL_MANIFEST = [
  { id: "json-formatter", name: "JSON Formatter", icon: "{}", order: 1, permissions: [] },
  { id: "base64",         name: "Base64 工具",    icon: "🔢", order: 2, permissions: ["fs:read"] },
  { id: "big-base64",     name: "大文件 Base64",  icon: "📦", order: 3, permissions: ["fs:read"] },
  { id: "system-info",    name: "系统信息",       icon: "🖥️", order: 4, permissions: ["sys:info", "window:hide"] },
] as const;
```

```ts
// src/tools/index.ts —— 只在 Renderer,负责「id → 组件」映射
export const TOOL_COMPONENTS: Record<string, React.ComponentType> = { ... }
```

**关键约束:共享文件里绝不能出现 React 组件。**

**3. `ctx`(能力上下文)在 Renderer 组装,Main 只负责「实现能力 + 校验」**

```ts
// Renderer:按当前工具的 permissions 裁剪出 ctx
// JsonFormatter(permissions: []) → ctx = {}            ← 什么都没有
// Base64Tool(permissions: ["fs:read"]) → ctx = { fs: {...} }
```

**4. 权限校验的三层模型**

| 层 | 机制 | 防什么 |
|---|---|---|
| ① 通道存在性 | 没声明权限的工具,对应 IPC 通道**根本不注册** | 越权调用(物理上不存在) |
| ② 来源校验 | `event.sender`(Electron 运行时注入,调用方改不了) | 伪造身份的调用 |
| ③ 入参校验 | 路径/大小/格式校验 | 合法来源传来的恶意数据 |

### 为什么这样设计

1. **单一数据源避免「两端不同步」** —— 若 Main 和 Renderer 各存一份完整清单,会出现「UI 显示有权限、Main 校验说没权限」这类极难排查的 Bug。共享纯数据文件让 TypeScript 在**编译期**保证两端一致。

2. **声明与实现分离是分期演进的接口位** —— 共享的只有元数据(`meta` + `permissions`),组件映射留在 Renderer。这个结构在阶段 7 做懒加载时,正好是插入 `React.lazy()` 的位置;在做运行时加载(B 方案)时,正好是「加载器」要替换的位置。**契约不变,只是数据来源变。**

3. **`ctx` 必须在 Renderer 组装,是技术约束不是选择** —— IPC 只能传数据(结构化克隆),**传不了函数**。`ctx.fs.selectAndReadFile` 这个对象必须存在于使用它的内存里。Main 就算组装好也传不过去。

4. **权限校验的依据不能来自调用方** —— 若用入参 `{ toolId: "base64" }` 做校验,攻击者填 `toolId: "system-info"` 即可冒充。**身份必须来自框架注入(`event.sender`)或物理上不存在(未注册的通道)。**

5. **`permissions` 在 A 阶段也立即有价值** —— 虽然编译时注册下所有代码可信、拦不住人,但它是**可被程序查询的元数据**:改通用机制时能一行 `filter()` 算出影响面;审计/文档/商店上架要求时能一眼看全能力清单。**「可查询 = 可自动化」,这是声明式优于命令式的根本原因。**

### 替代方案(已否决)

| 方案 | 否决理由 |
|---|---|
| 运行时扫描目录 + 动态 `import()`(方案 B) | 架构契约与 A **完全相同**,只多了「加载器」(readdir + 动态 import + 错误处理 + 路径安全校验)约 100 行。**没有权限模型的运行时加载 = 纯粹的安全漏洞** —— 应在理解权限模型之后再补 |
| Main 存清单,Renderer 通过 IPC 拉取(方案 β) | 能跑,但 Renderer 首屏要等一个 IPC 往返 → **首屏空白 + 需处理失败态**;且失去编译期类型校验 |
| Renderer 存清单,Main 启动时向 Renderer 要(方案 α) | **循环依赖**:Main 要先有窗口才能问 Renderer,而窗口是 Main 创建的。且权威性反了 —— 让保安向陌生人要监控录像 |
| 两边各存一份完整清单 | 两端会不同步(改一边忘另一边 / 字段内容不一致)→ 极难排查 |
| 继续用 `window.electronAPI` 扁平对象 | **违反最小权限**:不需要 Node 能力的工具也能调到全部能力。「按功能命名 + 一次性全暴露」无法做到按工具裁剪 |
| 在 Main 组装 ctx 传给 Renderer | **技术上不可能** —— 函数不可跨 IPC 序列化 |
| 用入参 `toolId` 做权限校验 | 调用方自己填的身份信息,可任意伪造,等于没校验 |

### 后果

**正面:**
- 加一个工具只需**改 1 个文件、加 1 个配置项**(`TOOL_MANIFEST` + 组件映射),侧边栏自动出现
- 权限从「隐式散落在实现里」变成「集中显式声明」,可查询、可审计
- 权限模型的三层防御为未来「运行时加载第三方插件」打好了地基

**代价与遗留问题:**
- 共享文件里新增了 `as const` 的元数据数组,**每加工具仍需改两个文件**(manifest + components),这是 A 方案的固有成本
- **`permissions` 在 A 阶段只是「声明」,不是「强制」** —— 编译时注册下所有代码可信,工具可直接 `import("node:fs")` 绕过。**真正的强制要在 B 阶段才成立**
- `ctx` 的裁剪逻辑在 Renderer 执行,**理论上可被 Renderer 内部代码绕过** —— 真正的边界仍然在 Main 的 handler 注册与 `event.sender` 校验

### 规模扩大 10 倍

- 工具增至 50 个:侧边栏需要分组/搜索;`TOOL_MANIFEST` 需要拆分为多文件按类目组织;组件映射必须做懒加载(50 个 React 组件全量 import 会拖慢启动)
- 若开放第三方插件:必须从 A 迁移到 B(运行时加载)+ 沙箱隔离 + 权限弹窗授权 + 签名校验,`permissions` 从「声明」升级为「运行时强制」
- Main 端 handler 需要按能力重组命名空间(`ctx:fs:*` / `ctx:sys:*`),并引入统一的校验中间件而非逐个 handler 手写
- 需要考虑工具间通信(事件总线 / 共享状态)→ 对应架构演进路线的 V4

---

## ADR-007: 工具契约与权限模型(阶段 5)

**状态**:✅ Accepted
**日期**:2026-10-08

### 背景

阶段 4 结束时,4 个工具全部硬编码在 [src/App.tsx](../apps/desktop/src/App.tsx)(侧边栏按钮 + 渲染分支各一处),Main 端也逐个手写 handler;而 [electron/preload.ts](../apps/desktop/electron/preload.ts) 把**全部能力**一次性 `exposeInMainWorld`,导致 JSON Formatter(纯前端字符串处理)也能调到 `bigBase64()` —— 最小权限原则被违反。

需要一套「工具可插拔 + 权限可声明」的架构,为未来开放第三方插件打地基。

### 决策

1. **编译时注册,不做运行时加载(方案 A)** —— 工具是源码模块,通过 import 数组注册
2. **单一数据源 + 声明与实现分离**:
   - `shared/tool-manifest.ts` 只放**纯数据**(`meta` + `permissions`),Main 与 Renderer 各自 import
   - `src/tools/index.ts` 放 `id → React 组件` 映射,**只在 Renderer**
3. **`ctx` 能力注入**:工具只接收 `ctx`,永不直接接触 `ipcRenderer`
4. **`ctx` 在 Renderer 按 `permissions` 裁剪组装**,Main 不组装(技术上也不可能 —— 函数不可跨 IPC 序列化)
5. **Main 三层权限校验**:①通道存在性(没声明 → 通道不注册)②来源校验(`event.sender`)③入参校验
6. **身份标识不来自入参**:禁止用 `args.toolId` 做校验

### 理由

1. **单一数据源避免两端不同步**:各存一份会出现「UI 显示有权限、Main 校验说没权限」这类极难排查的 Bug;共享纯数据文件让 TypeScript 在**编译期**保证一致
2. **声明与实现分离是分期演进的接口位**:共享的只有元数据,组件映射留在 Renderer。阶段 7 做懒加载时这里是插入 `React.lazy()` 的位置;迁移到 B 方案时这里是「加载器」要替换的位置 —— **契约不变,只是数据来源变**
3. **ctx 必须在 Renderer 组装是技术约束而非选择**:IPC 只能传数据(结构化克隆),函数不可序列化
4. **ctx 的真正价值是「裁剪」不是「封装」**:`electronAPI` 按功能命名且一次性全暴露;`ctx` 按能力命名且按工具裁剪 —— 无权限的工具拿到的 `ctx` 是 `{}`
5. **身份必须来自框架或物理不存在**:入参里的 `toolId` 由调用方填写可任意伪造;`event.sender` 由运行时注入不可篡改;未注册的通道则根本调不通
6. **A 到 B 是连续迁移不是重写**:两者架构契约完全相同,B 只多一个加载器(≈100 行)。**没有权限模型的运行时加载 = 纯粹的安全漏洞**,所以应先理解权限模型再做 B

### 后果

- 加一个工具只需改 2 个文件(manifest 一条 + 组件映射一行),侧边栏自动出现
- 权限从「隐式散落在实现里」变成「集中显式声明」,可 `filter()` 查询影响面、可自动生成文档、满足商店上架的能力清单要求
- **A 阶段 `permissions` 只是声明不是强制** —— 编译时注册下所有代码可信,工具可直接 `import("node:fs")` 绕过;真正的强制要等 B 阶段
- 遗留:`ctx` 的裁剪在 Renderer 执行,**理论上可被 Renderer 内部代码绕过** —— 真正的边界仍在 Main 的 handler 注册与 `event.sender` 校验
- 遗留:每加工具仍需改 2 个文件,这是 A 方案的固有成本

---

## ADR-008: 通道命名规则与权限裁剪实验(阶段 5)

**状态**:✅ Accepted
**日期**:2026-10-12

### 背景

阶段 5 实现 ctx 能力注入时,需要把旧的扁平通道名(`tool:select-and-read-file`、`tool:big-base64`、`tool:get-system-info`、`window:hide`)改为按 `tool:{toolId}:{permission}` 三段命名,使通道本身就能表达「哪个工具申请了什么权限」。同时通过 Bug-004 注入实验验证了权限裁剪失效的实际影响。

### 决策

1. **通道命名采用三段式 `tool:{toolId}:{permission}`**:
   - `tool` = 前缀分组(所有工具相关通道统一前缀)
   - `{toolId}` = 调用方工具 id(如 `base64`、`system-info`)
   - `{permission}` = 权限标识(如 `fs:read`、`sys:info`、`window:hide`)

2. **通道名改造映射**:
   | 旧 | 新 |
   |---|---|
   | `tool:select-and-read-file` | `tool:base64:fs:read` |
   | `tool:big-base64` | `tool:big-base64:fs:read` |
   | `tool:get-system-info` | `tool:system-info:sys:info` |
   | `window:hide` | `tool:system-info:window:hide` |

3. **Main 启动时运行 `auditPermissions()` 审计函数**:打印每个工具的权限声明 + 按权限反查工具列表,确认声明与注册一致

4. **Bug-004 实验教训写入 buildContext 注释**:权限裁剪逻辑被注释掉的 Bug 在阶段 5 无安全危害(代码可信可绕过 ctx),但在阶段 7 是致命漏洞

### 理由

1. **三段命名让通道名本身就是权限声明的一部分** —— 不需要查文档就知道 `tool:base64:fs:read` 是 Base64 工具申请的文件读取能力
2. **未声明权限的工具对应通道不注册** —— `json-formatter` 没声明 `fs:read`,所以 `ipcMain.handle("tool:json-formatter:fs:read")` 根本不存在,调用直接 reject。这是「没建这条路」比「拦住了」更强
3. **审计函数让权限声明可验证** —— 启动时打印权限映射,不正常一眼看出

### 后果

- 通道名从「功能描述」变成「权限声明的一部分」,可读性提高
- `auditPermissions()` 在每次启动时打印权限审计表,方便排查不一致
- Bug-004 的实验教训永久记录在 `context-factory.ts` 注释里,防止未来「简化」裁剪逻辑

---

## ADR-009: 自动更新的信任边界(阶段 6-4)

**状态**:✅ Accepted
**日期**:2026-10-20

### 背景

引入 electron-updater 时暴露了一个必须显式记录的问题:**「自动更新」本质是把远端代码送进用户机器并执行的合法通道**,它的信任边界到底在哪?

阶段 6-2 我们决定**跳过代码签名**。这条决策的真实代价必须被量化,否则它会退化成一句说不清的「少一道保险」。

### 决策

1. **更新链路按三层划分职责,任何一层都不能替代另一层**:

   | 层 | 管什么 | 靠什么 |
   |---|---|---|
   | HTTPS | **传输** | 服务端证书 |
   | `app-update.yml`(打包时生成) | **去哪儿** | 构建时写死,运行时不可改 |
   | 代码签名 + `publisherName` | **执行** | Authenticode 证书 |

2. **当前项目明确处于「执行层不设防」状态,并已文档化**:
   - `build.win` 未设 `publisherName` → `NsisUpdater.verifySignature()` 读不到就 `return null`,**整个验签被跳过**(`node_modules/electron-updater/out/NsisUpdater.js:84-99`)
   - 未做代码签名 → 即使设了 `publisherName`,也没有签名可比对
   - 于是 `latest.yml` 里的 sha512 成为唯一防线 —— 而它只防「传坏」,不防「换包」(哈希与它校验的目标来自同一个来源,自洽不构成信任)

3. **HTTPS 只用于生产**;本机 `http://127.0.0.1:8080` 是纯测试用途,已在 `dev-app-update.yml` 与 `build.publish` 中注明

4. **不接受「签名是保险」这种模糊说法**:签名保护的区间是「下载完成 → 执行之前」。它**不**保护版本号欺骗,也**不**保护可用性(拒绝服务)。

### 理由

1. 三层各管一段、互不替代 —— 这才是纵深防御的真实含义:没有哪一层管全部
2. `publisherName` 是唯一能把「这份文件是谁签的」交还给**机器判定**的机制,不依赖「我信得过的那个 URL」
3. 「恶意用户改本地 `app-update.yml`」这个场景**不构成真实威胁**:能写安装目录 = 能改 `app.asar` = 已经能执行任意代码。**前提比结果强**,这不是一条真实攻击路径
4. 真正需要防的是**控制更新源**的攻击(服务器被入侵 / CDN 配错 / DNS 劫持 + http / 域名过期)

### 后果

- 上线前必须补齐:`publisherName` + 真实代码签名 + HTTPS 域名。否则自动更新通道**等于不设防**
- 已知且接受的风险:签名挡不住「一直提示更新、装又装不上」这类**告警疲劳**攻击 → 需要提示节流 + 服务端监控(阶段 7+)
- ⚠ 记录一个源码层面的坑:打开 `allowPrerelease` 会**自动把 `allowDowngrade` 改成 `true`**(`AppUpdater.js:31-44`),要关回去必须在它之后对 `allowDowngrade` 再设一次

## ADR-010: 跨版本自检用「痕迹文件」,而不是无条件报喜(阶段 6-4)

**状态**:✅ Accepted
**日期**:2026-10-22

### 背景

自动更新最大的认知盲区是**「装到底成功了没有」**。

`update-downloaded` 事件只证明「包下载完了」。而「退出时安装」这条默认路径的执行者不是应用自己 ——
是 `electron-updater` 拉起的一个**独立安装器进程**,它跑起来的那一刻应用已经退出了。等应用再次
启动时,它只能看到一件事:**版本号变没变**。

版本号变没变,不足以区分三种完全不同的现实:

| 现实 | 版本号 |
| --- | --- |
| 安装成功 | 变了 |
| 用户主动取消(选了「这次不装」) | 没变 |
| 安装器报错 / 被 SmartScreen 拦 / 被任务管理器杀掉 | 没变 |

后两者在应用眼里一模一样,于是产生两个方向的错误:**该报的没报**(Bug-008 的形状),
**不该报的乱报**(Bug-013 的形状)。

### 决策

1. **在「决定把安装交给安装器」的那一刻,往 `userData` 写一个痕迹文件**(`update-applied.json`),
   内容只有 `{from, to, stagedAt}`。它是"我委托过这件事"的唯一凭据。

2. **启动时读痕迹 + 与 `app.getVersion()` 比对**,三分支:

   | 条件 | 判定 | 动作 |
   | --- | --- | --- |
   | `version === 痕迹.to` | 装成功了 | 通知 C:「已更新到 x.y.z(原 a.b.c)」,删痕迹 |
   | `version !== 痕迹.to` | 委托过但没生效 | `warn` 说明没生效,删痕迹 |
   | 痕迹不存在 | 什么都没发生 | **一个字都不说** |

3. **任何「放弃安装」的路径都必须先作废痕迹**:用户选「仅退出」、取消下载、退出前取消 ——
   一律 `cancelInstallPending()`,然后再关 `autoInstallOnAppQuit`。顺序不能反。

4. **痕迹必须写在 `userData`,不能写在安装目录**。安装目录会在升级时被覆盖。

5. **读痕迹要宽容**:先剥掉 BOM 再 parse(Bug-014);真正解析失败才视为坏文件,并且**改名保留现场**
   而不是直接删。

### 理由

1. **版本号本身信息量不足**,必须额外注入一个"期望值"才能把"没变"拆成两种现实。痕迹文件就是
   那个期望值的载体 —— 它是**唯一能跨进程、跨启动存活**的证据。
2. **它让 C 从"猜"变成"证据"**。没有痕迹时,"已更新到 x.y.z"这句提示只能靠版本号变化去猜,
   而版本号变化的原因可能根本与更新无关(用户手动装了新版、降级后又升回来)。
3. **与 ADR-009 的分层一致**:痕迹文件管**结果归因**,与"信任边界"是两件不同的事,不重叠。
4. **实测确认了前提成立**(2026-10-22):先写痕迹 → NSIS 静默覆盖升级 0.1.2 → 0.1.3 → 痕迹
   **完好无损**。如果这条不成立,方案从一开始就是错的。

### 后果

- 多了一个需要维护的磁盘文件。但它**可以自愈**:痕迹与版本对不上时删掉即可,最坏结果是漏一次
  提示,不会卡死在任何状态。
- 已知不覆盖的情况:**OS 关机/注销触发的退出**。那条路径不走退前询问,`autoInstallOnAppQuit`
  会静默生效 —— 痕迹照样能记录结果,但用户没被问过(B 项失效)。这是刻意接受的:关机时弹窗
  更糟。
- 这条思路可以推广:凡是"动作发生在本进程生命周期之外"(更新、外部安装器、系统重启后的续做),
  都需要一个**跨启动的意图痕迹**,而不是靠结果反推意图。

## ADR-011: 文档结构 v2 —— 分层职责与单一 ADR 源（2026-12-04）

**状态**:✅ Accepted
**取代**:ADR-002（项目文档结构）

### 背景

ADR-002 定下的六个文件在阶段 1–7 期间被持续追加，出现四类问题：

1. **ADR 编号重复且断档**：`architecture.md` 与 `decisions.md` 各自一套 ADR-001/002/003；`decisions.md` 缺 ADR-006。
2. **职责重叠**：`architecture.md` 同时写实现快照、完整 ADR、阶段复盘；同一决策在三处各有一份。
3. **模板与真实记录混排**：`bug-lab.md` / `performance.md` 开头留着 `Bug-001: [标题]`、`Perf-001: [标题]` 占位，与真实记录同号。
4. **没有入口**：11 个文档没有索引，读者不知道先读哪个。

### 决策

1. **按「回答什么问题」分层**，每层一个主文件：方法 / 状态 / 决策 / 实现 / 证据 / 复习 / 规范 / 规划。索引见 `docs/README.md`。
2. **ADR 只保留一个编号源**：`decisions.md`。`architecture.md` 中的历史 ADR 降级为「设计快照」，ADR-006 正文迁入本文件，编号 001–011 连续。
3. **文件名保持不变**：不引入数字前缀；阅读顺序由 `docs/README.md` 承担。理由是仓库里有 30+ 处对文件名的引用（含源码中的用户提示），改名会把一次整理变成跨文件回归。
4. **HTML 可视化移入 `docs/assets/`**：它们是同一份复习内容的交互版，不与 Markdown 争夺阅读顺序。
5. **模板与记录分离**：模板改名为「模板：…（复制使用）」，不再占用 `Bug-001` / `Perf-001` 编号。
6. **不建第二份学习进度文件**：`knowledge-map.md` 承担 ai-learning-workflow 中 `learning-progress.md` 的职责。

### 理由

- 读者真正的问题是「我现在该看哪个」，不是「文件按字母序排好了吗」。分层 + 索引直接回答前者。
- **编号是身份**：同一编号指向两篇不同 ADR，会让「→ ADR-005」这类引用失去意义。连续性比美观重要。
- **ADR 自己也要能被追溯**：本文件同时是这次整理的记录。以后有人问「为什么 docs 长这样」，答案在这里。

### 后果

- 新增文档的落位规则明确：先问「它回答哪个问题」，再选层；跨层内容拆开写，用链接连接。
- `architecture.md` 不再承载 ADR 编号；引用 ADR 时统一指向 `decisions.md`。
- 代价：`architecture.md` 的「设计快照」与 `decisions.md` 的 ADR 仍有内容重叠（快照是当时的实现细节）。这是刻意保留的 —— 复盘需要现场，ADR 需要结论，两者不互相替代。

## ADR-012: pnpm monorepo 与 apps 边界（2026-12-17）

**状态**:✅ Accepted
**日期**:2026-12-17

### 背景

阶段 7 结束时仓库是单包结构：`electron/`、`src/`、`shared/`、`scripts/`、`build/` 都在根目录，一份 `package.json` 同时承担桌面端和文档脚本。接下来要加一个下载站（React + Tailwind）和 Windows / macOS 双端 CI 发布，单包结构会带来三个问题：

- 站点依赖（React、Tailwind、Vite 插件）和桌面端依赖混在一棵树里，打包白名单再小心也容易误伤。
- 两套构建产物（桌面端 `dist/` 与 `dist-electron/`，站点 `dist/`）共用根目录约定，CI 的产物上传路径分不清归属。
- 发布脚本读桌面端版本号，站点读发布清单，两边的职责在一份 `package.json` 里没有边界。

### 决策

1. **根包私有**：根 `package.json` 只保留 `private: true`、`packageManager: pnpm@12.21.0`、`engines`（Node >=20、pnpm >=12）和跨包脚本，不声明 `dependencies`。
2. **两个 app**：`apps/desktop`（`toolbox-desktop`，Electron 桌面端）与 `apps/site`（`toolbox-site`，下载页）。原有的 `electron/`、`src/`、`shared/`、`scripts/`、`build/`、`electron-builder.yml`、`dev-app-update.yml` 迁入 `apps/desktop/`；`apps/site/` 是新建的。
3. **暂不抽 `packages/shared`**：桌面端的 `shared/`（工具清单、主题、git-proxy 归一化契约）目前只有桌面端一个消费者；站点读的是 CI 生成的 `download-manifest.json`，不 import 桌面端类型。出现第二个消费者再抽。
4. **pnpm 12 为默认包管理器**：`packageManager` 写 `pnpm@12.21.0`，`pnpm-workspace.yaml` 声明 `apps/*`，提交 `pnpm-lock.yaml`，CI 一律 `--frozen-lockfile`。
5. **catalog 统一版本**：React、React DOM、Vite、TypeScript 等两端都用到的包只在 `pnpm-workspace.yaml` 的 `catalog` 里写一次，两个 app 的 `package.json` 写 `catalog:` 引用；单端专用的包（electron、tailwindcss 等）留在各自的 `package.json`。
6. **CI 走官方 registry**：workflow 里设 `NPM_CONFIG_REGISTRY: https://registry.npmjs.org/`；本地 `.npmrc` 仍保留 npmmirror，只影响开发机。
7. **不启用 `node-linker=hoisted`**：先用 pnpm 默认的符号链接布局，`electron-builder --dir` 打包后用 asar 抽查确认依赖被收进包内；若后续发现缺失再启用。

### 理由

- 一个包只服务一个产物，CI 的 job、缓存和产物上传路径可以一一对应。
- 共享代码在没有第二个消费者时抽象是成本；`shared/` 留在桌面端内，等站点真的需要同一份契约再迁移。
- 锁文件加 catalog 把「两边版本不一致」挡在安装阶段。
- 本地镜像只影响开发机，CI 用官方源，两者不冲突。

### 后果

- 文档、脚本、CI 里的路径统一写成 `apps/desktop/...` 与 `apps/site/...`；根目录旧路径在迁移中删除。
- 新增依赖先判断归哪个 app；只有两个 app 都用时才进 catalog。
- pnpm 符号链接布局与 `electron-builder` 的 asar 打包是已知风险点，目前只有本地 `--dir` 打包加 asar 抽查，CI 尚未验证。

---

## ADR-013: git-proxy 的域操作与安全边界（2026-12-17）

**状态**:✅ Accepted
**日期**:2026-12-17

### 背景

阶段 8 加入第五个工具 git-proxy：把全局 git 配置的 `http.proxy` 指向本地代理，用完再还原。它和前四个工具（JSON 格式化、Base64、大文件 Base64、系统信息）不同，会读写用户机器上的全局 git 配置，属于有副作用的域操作。需要回答两个问题：Renderer 能要求 Main 做什么，以及操作失败或被打断时如何不把用户原有的配置写坏。

### 决策

1. **只暴露三个语义化动作**：`status` / `enable(address)` / `disable`，对应通道 `tool:git-proxy:git:proxy:status`、`:enable`、`:disable`。不提供 `runCommand`，命令字符串、参数数组、执行目录全部留在 Main。
2. **按清单条件注册**：`main.ts` 先检查 `TOOL_MANIFEST` 里 git-proxy 是否声明了 `git:proxy` 权限（`gitProxyDeclared`），为真才注册这三个通道。删掉清单里的权限，通道就真的不存在，Renderer 调用会被 reject。
3. **归一化契约共享**：`apps/desktop/shared/git-proxy.ts` 的 `normalizeProxyAddress()` 是纯函数，Main 与 Renderer 加载同一份。接受纯端口、`host:port`、带协议三种写法，协议只允许 `http`/`https`/`socks4`/`socks5`/`socks5h`，最长 512 字符，拒绝空白，端口 1 至 65535。
4. **固定 `execFile`**：只调用 `execFile("git", args)`，不经 shell，参数以数组传入，不存在引号或分号拼接；单次调用 `timeout` 8000ms，`maxBuffer` 1MB。
5. **只管理 `http.proxy`**：旧版本留下的 `https.proxy` 只读取并提示（`legacy-https-proxy`），不写入。读取区分三种形态：`unset`、`empty`、`value`；写回时先 `--unset-all` 再逐条 `--add`。
6. **接管前先快照**：状态文件在 `userData/git-proxy-state.json`，保存 `original`（第一次接管时的原值，之后不覆盖）、`last`（最近一次写入的值）和 `mode`；先写临时文件再 rename。文件损坏时改名为 `.broken` 并产生 `state-recovered` 告警，不静默覆盖。
7. **模式由当前值和快照共同推导**：`direct`（未设值）、`proxy`（当前值等于 `last`）、`restored`（等于 `original`）、`unmanaged`（既不是 `last` 也不是 `original`，说明被外部改过）。另有 `proxy-removed-externally` 与 `changed-externally` 两个告警表达外部改动。

### 理由

- 暴露语义动作而不是命令通道，Renderer 即使被注入也只有一个能力：改 git 的代理键。
- 快照放在 `userData` 而不是用户目录：状态跟着应用走，换安装位置或多版本共存时不会互相覆盖。
- 还原写回的是 `original` 而不是简单 unset：用户原本就有公司代理时，「关闭工具」应该回到接管前的值。
- 损坏的状态文件保留 `.broken` 现场，比覆盖后假装无事更容易排查。

### 后果

- 当前限制：只有 git-proxy 的三个通道按清单条件注册，其他 handler 仍无条件注册；Main 没有对 `event.sender` 做来源校验；Renderer 侧对 `ctx` 的裁剪只是减少暴露面，不构成安全边界；`auditPermissions()` 目前只打印日志，不做拦截。
- 工具依赖 PATH 里的 `git`；`git --version` 失败时 status 直接报错并提示安装 Git。
- 只写 `--global` 作用域，不碰仓库级配置。

---

## ADR-014: 下载站与 GitHub Actions / Pages 发布（2026-12-17）

**状态**:✅ Accepted
**日期**:2026-12-17

### 背景

桌面端有了 Windows 与 macOS 安装包，需要一个公开页面展示产品、提供各平台下载，并且不花钱。可选做法有：手工上传到 Release 后在 README 贴链接、用第三方静态托管、或者用仓库自带的 GitHub Actions 与 GitHub Pages。

### 决策

1. **站点是 React + Tailwind v4 的静态站**：放在 `apps/site`，Vite 构建，产物 `apps/site/dist`，不引入服务端。页面包含产品介绍、工具列表、下载卡片、安装说明和截图（`src/assets/shots/hero.png`）。
2. **GitHub Actions 负责构建与发布**：`.github/workflows/release.yml` 在推送 `v*` 标签或手动 `workflow_dispatch` 时触发。`verify` 校验标签与 `apps/desktop/package.json` 的版本一致并构建两端；`build-win` 在 `windows-latest` 上产出 NSIS x64 安装包；`build-mac` 在 `macos-14` 上产出 dmg 与 zip 的 arm64 / x64 包；`release` 合并产物、生成清单、创建 Release 并上传资产；`site` 部署 Pages。
3. **清单由 CI 生成，站点同源读取**：`scripts/make-manifest.mjs` 扫描产物目录写出 `download-manifest.json`，随 Release 上传，也作为 artifact 交给站点 job 放进 `apps/site/public/`。页面在运行时读取同源的 `download-manifest.json`（`fetch` 的地址是 `import.meta.env.BASE_URL` 加文件名），不调用 GitHub API，避免匿名 API 限流与跨域问题；清单缺失时页面提示「暂时没有读取到发布清单」，并引导去 Releases 页。
4. **发布走 GitHub Pages**：`site` job 用 `actions/configure-pages@v5`、`upload-pages-artifact@v3`、`deploy-pages@v4`；`release.yml` 与 `site.yml` 共用 `concurrency: group: pages`，避免两次部署互相覆盖。Pages 的 Source 设为 GitHub Actions。
5. **站点日常更新单独成流水线**：`.github/workflows/site.yml` 在 `apps/site/**` 等路径推送到主分支时重新构建部署，并尝试从最新 Release 拉取 `download-manifest.json`；没有 Release 时继续部署，页面显示暂无发布清单。
6. **当前不签名**：Windows 安装包未做代码签名，macOS 配置 `identity: null`。macOS 上未签名应用的自动更新不可用，应用内检查更新会打开 Releases 页面（`https://github.com/jacket-sikaha/electron-toolbox-learning/releases/latest`）。
7. **仓库是 public，资产永久公开**：Release 里的安装包对任何人可下载，这是分发方式本身，不视为泄露。

### 理由

- 没有预算：GitHub Actions 的 Windows / macOS runner 与 GitHub Pages 都在现有仓库能力内，不需要额外服务器或域名。
- 清单同源读取让页面在没有 GitHub API 配额的情况下也能拿到文件名、大小和 sha256。
- 清单只在 CI 生成一次，Release 资产和页面展示不会各说各话。

### 后果

- 发布流程依赖 tag 与版本号一致；版本号只在 `apps/desktop/package.json` 一处维护。
- macOS 用户首次打开需要在「隐私与安全性」里选择「仍要打开」；Windows 会触发 SmartScreen 提示。安装说明已写在页面里。
- CI 使用官方 npm registry（`NPM_CONFIG_REGISTRY`），不受开发机镜像影响。

---

(后续 ADR 持续追加)
