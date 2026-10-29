# Architecture

> 架构决策与演进记录。每个阶段完成或重大架构调整时更新。

---

## ADR-001:阶段 1 最小实现架构

**日期**:2026-10-07

### 决策

采用 Main + Preload + Renderer 三文件结构:

```
electron/main.ts      ← Main 进程入口
electron/preload.ts   ← Preload 桥(阶段 1 空实现)
src/                  ← Renderer(React SPA)
```

### 关键设计

| 设计 | 决策 | 理由 |
|------|------|------|
| nodeIntegration | false | Renderer 不直接拥有 Node,防止 XSS 升级为系统级入侵 |
| contextIsolation | true | 隔离 Preload 与 Renderer 上下文 |
| preload | 阶段 1 空文件但配置必填 | 为阶段 2 扩展留架构位,防止后续图省事开 nodeIntegration |
| dev/prod 判断 | `!app.isPackaged` | Electron 原生 API,不依赖构建工具 |
| dev 加载 | `loadURL('http://localhost:5173')` | Vite HMR |
| prod 加载 | `loadFile(join(app.getAppPath(), 'dist', 'index.html'))` | 无 dev server 时读本地文件 |
| 外链处理 | `setWindowOpenHandler` + `shell.openExternal` | 防止在 Electron 内被钓鱼 |
| 窗口创建时机 | `app.whenReady().then(createWindow)` | 过早会抛 'Cannot create BrowserWindow before app is ready' |
| 窗口关闭 | `window-all-closed` + `platform !== 'darwin'` 判断 | macOS 关窗口≠退出应用 |

### 为什么这样设计

1. **最小权限原则**:JSON Formatter 不需要 Node API,逻辑放 Renderer;Renderer 默认碰不到 Node。
2. **安全姿势锁死**:从一开始就用 `nodeIntegration:false + contextIsolation:true + preload`,避免后续安全退化。
3. **架构稳定性**:Preload 文件即使阶段 1 是空的也建立并配置,阶段 2 加文件 IO 时只改 Preload 内部,不动 Main 的窗口创建逻辑。

### 替代方案

- `nodeIntegration:true`(早期 Electron 默认):Renderer 直接拥有 Node —— ❌ 任意 XSS → 系统级入侵
- 不建 Preload 文件:阶段 1 能跑,但阶段 2 加 IPC 时要重写 BrowserWindow 配置,架构不稳定
- 用 `process.env.NODE_ENV` 判断 dev/prod:依赖构建工具和外部环境变量,易出错

### 规模扩大 10 倍

- 工具从 1 个增到 10+ 个:需要插件化架构(阶段 5),当前 App.tsx 的 if/else 渲染不可持续
- Main 入口会膨胀:需要拆分窗口管理、IPC handler 注册、生命周期管理为独立模块
- Preload 会膨胀:需要按工具拆分暴露的 API,引入分层 Preload 或动态加载

---

## 复盘:阶段 1

### 本次核心机制

- Electron 三进程模型:Main(主线程、Node 能力、窗口管理)/ Renderer(React 页面、默认无 Node)/ Preload(受控桥)
- app.whenReady() 生命周期:创建窗口的唯一正确时机
- dev/prod 加载方式差异本质:dev 走 http、prod 走 file://,因为 prod 没有 dev server
- 安全配置三件套:nodeIntegration:false + contextIsolation:true + preload

### 为什么这样设计

- Renderer 不需要 Node 就不给 —— 最小权限
- 安全姿势从一开始锁死 —— 防止后续安全退化
- Preload 文件即使空也建立 —— 架构稳定,扩展时不改 Main

### 哪些代码可以交给 AI

- JsonFormatter.tsx(纯 UI + 逻辑)
- styles.css
- vite.config.ts / tsconfig
- index.html / src/main.tsx

### 哪些知识必须自己掌握

- electron/main.ts 里的 7 个关键设计(进程模型 / 安全配置 / dev/prod / 生命周期 / 外链 / 平台差异)
- nodeIntegration / contextIsolation / preload 三个配置项的安全含义
- app.isPackaged vs process.env.NODE_ENV 的工程取舍

### 最容易出现的 3 个 Bug

1. **窗口不出现**:app.whenReady() 未调用,或 createWindow 在 ready 前执行
2. **prod 模式白屏**:loadFile 路径错误(__dirname 在打包后指向 asar 内,需要 app.getAppPath() 或 process.resourcesPath)
3. **窗口内外链跳转异常**:未配置 setWindowOpenHandler,导致外链在 Electron 窗口内打开

### 一个性能风险

- 阶段 1 还没有真正的性能瓶颈,但要注意:每个 BrowserWindow 都是独立 Chromium 实例,多窗口时内存成本高(阶段 5 深挖)

### 一个安全风险

- 阶段 1 暴露的 `version: "0.0.0-placeholder"` 是无意义字符串,但**原则**:Preload 暴露的任何东西都要审视是否必要。阶段 2 引入文件 IO 时,API 暴露面会扩大,必须配合输入校验。

### 一个面试问题

> Q:Electron 为什么不让 Renderer 直接拥有 Node 能力?如果不允许,那 Renderer 怎么调系统 API?
>
> A:Renderer 必须渲染不可信数据(用户输入、第三方 API 返回),如果它直接拥有 Node 能力,任意 XSS 漏洞都会升级为系统级入侵。Preload 是受控桥:通过 contextBridge 暴露白名单 API + 输入校验,即使 Renderer 被攻破,攻击者也只够不到系统。

### 如果规模扩大 10 倍

- 工具数 10+:当前 App.tsx 的 if/else 渲染不可持续 → 阶段 5 插件化架构
- IPC handler 50+:集中注册不可持续 → 分模块注册 + 类型安全 IPC(阶段 2 引入)
- Preload 100+ API:单文件不可持续 → 分工具拆分暴露面(阶段 5)
- 多窗口:每窗口独立 Chromium 内存成本 → 共享渲染进程或隐藏工具进程(阶段 5)

---

## ADR-002:阶段 2 IPC 架构与安全设计

**日期**:2026-10-08
**状态**:✅ Accepted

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

---

## ADR-003:阶段 4 大文件处理架构(Stream + Worker Threads)
**日期**:2026-10-08

### 决策

大文件 Base64 工具采用「Stream 分块读 + Worker 线程编码 + 进度单向推送」的三段式架构:

```
Renderer ──invoke──▶ Main 主线程 ──dialog 选文件──▶ createReadStream 分块
                          │                              │
                          │                              ▼ postMessage
                          │◀── 结果回传 ──── Worker 线程(Base64 编码)
                          │
                          ├──event.sender.send("base64:progress")──▶ Renderer(进度)
                          └──invoke 返回值(最终结果)──────────────▶ Renderer
```

### 关键设计

| 设计 | 决策 | 理由 |
|------|------|------|
| 分块读取 | `createReadStream(path, { highWaterMark: BLOCK_SIZE })` | 内存占用从 O(文件大小) 降到 O(块大小) |
| 块大小 | `3 * 1024 * 1024`(3145728) | **必须是 3 的倍数**(Base64 分组语义,见 Bug-003) |
| 编码位置 | Worker 线程(`base64-worker.ts`) | CPU 密集计算必须搬离主线程,否则整个应用卡死 |
| Worker 位置 | 开在 Main 而非 Renderer | Main 已持有文件数据;开在 Renderer 要跨 IPC 搬两次 100MB |
| 背压控制 | `for await (const chunk of stream)` | 读一块 → 等编码完 → 再读下一块,内存恒定 |
| Worker 生命周期 | `finally { await worker.terminate() }` | 防线程泄漏(点 10 次泄漏 10 个线程) |
| 进度通信 | `webContents.send` + `ipcRenderer.on` | invoke 是「一次调用一个返回值」,进度需要「一次调用多次更新」 |
| 进度节流 | 最短 100ms 一次 | 否则小分块会推上千次,把 IPC 通道打满 |
| 订阅清理 | Preload 返回 unsubscribe 函数,组件 `useEffect` 返回它 | 防监听器累积,否则一次推送触发 N 次回调 |
| 构建登记 | Worker 也是 vite-plugin-electron 的独立 entry | 忘了登记 → `new Worker()` 抛 Cannot find module |
| 正确性护栏 | 主线程 + Worker 两层 3 倍数断言 | 把 Bug-003 的教训变成代码,防止复发 |

### 为什么这样设计

1. **两个瓶颈需要两个武器**:内存爆 → Stream 分块;界面卡 → Worker 线程。只解决一个不够。
2. **「异步」不等于「不卡」**:异步解决的是「等待」(读磁盘),不解决「计算」(Base64 编码)。计算要离开主线程只能靠 Worker/child_process/utilityProcess。
3. **Main 卡死比 Renderer 卡死严重**:Renderer 卡只有那个窗口无响应;Main 卡则所有窗口、菜单、托盘、IPC 全部冻结,用户会以为程序死了去强杀。
4. **数据流最短原则**:文件数据从磁盘进 Main,就地在 Main 交给 Worker,结果不出 Main 进程 —— 避免跨 IPC 搬运大块数据。
5. **进度必须用推送模式**:invoke/handle 的语义是「一问一答」,无法承载「持续更新」。

### 替代方案

- **fs.readFile 一次性读入**:100MB 文件 → 主进程 OOM + 界面卡死 ❌
- **在 Renderer 用 Web Stream + Worker**:Renderer 读不了本地文件;且要实现得先向 Main 要 100MB(IPC 传输一大坨 Uint8Array),编码完再传回 ❌
- **在主线程编码(不用 Worker)**:进度条能走,但界面全程冻结,Main 的菜单/托盘 IPC 全部无响应 ❌
- **用 btoa 代替 Buffer.toString('base64')**:btoa 只接受字符串,且对非 Latin-1 字符抛 InvalidCharacterError ❌
- **进度用 invoke 反复调用**:语境错误,且会造成 IPC 风暴 ❌

### 后果

- **正面**:可处理任意大小文件,内存占用与文件大小解耦;界面全程流畅;进度可视。
- **代价**:structured clone 复制 chunk 有拷贝开销(Worker 的固有成本);代码复杂度上升(Worker 通信、请求-响应配对、进度节流、订阅清理)。
- **遗留**:结果仍是「一次性返回完整 Base64 字符串」—— 若文件达到 GB 级,返回的字符串本身会撑爆内存。真正的终极方案是「边编码边写文件」,留待后续阶段。

---

## 复盘:阶段 3

### 本次核心机制

- **窗口 close 事件拦截**:托盘应用不退出,而是在窗口 close 时 `event.preventDefault()` + `hide()`
- **isQuitting 意图标记**:区分「点 × 想隐藏」与「点退出想真走」两种意图
- **quit / exit / destroy 三者语义**:quit 发起优雅退出流程(可拦)、exit 强制退出(不可拦)、destroy 直接销毁(不触发 close)
- **before-quit 兜底**:覆盖系统关机、Cmd+Q 等所有退出路径
- **hide vs destroy**:hide 保留渲染进程(内存常驻、重开瞬间);destroy 释放内存(重开慢)
- **托盘引用必须模块级持有**:局部变量会被 GC 回收,图标莫名消失

### 为什么这样设计

- 托盘应用的语义是「常驻后台」,关窗口 ≠ 退出应用 → 必须拦截 close
- 拦截 close 需要一个「是否真的要退出」的开关,否则无法区分意图 → isQuitting
- 退出路径不止一条(托盘菜单、系统关机、快捷键),单一位置设置标记不可靠 → before-quit 兜底

### 哪些代码可以交给 AI

- SystemInfoTool.tsx 的展示布局、进度条、格式化函数
- preload.ts 的类型定义和 API 暴露
- 托盘图标的内联 base64 占位图

### 哪些知识必须自己掌握

- close / closed / before-quit 三个事件的时机与能力差异
- app.quit() 是「发起退出流程」而非「强制退出」——它会触发 close
- isQuitting 开关的必要性与「先设标记再调 API」的顺序要求
- hide() 与 destroy() 的资源语义差异
- Tray / BrowserWindow 引用必须模块级持有(防 GC)

### 最容易出现的 3 个 Bug

1. **退出顺序反了**(Bug-002):`app.quit()` 写在 `isQuitting = true` 之前 → 窗口被 hide、托盘被 destroy、进程还在,应用变成退不掉的僵尸
2. **托盘局部变量被 GC**:`const tray = new Tray()` 写在函数内 → 函数执行完图标消失
3. **before-quit 里清理后退出被中止**:清理动作已执行但进程没退,状态不一致

### 一个性能风险

- `hide()` 的窗口渲染进程仍然存活,常驻内存约 50-100MB。托盘应用「秒开」的代价是内存。多窗口场景下这是主要内存成本(阶段 5 展开)

### 一个安全风险

- 托盘菜单里的「退出」如果暴露给 Renderer(比如加一个 `window:quit` IPC),那么 Renderer 一旦被 XSS 攻破,攻击者就能强制关闭应用 → 拒绝服务。当前实现把退出留在 Main 内部(托盘菜单回调),Renderer 只能 `hide`,是正确的最小权限设计

### 一个面试问题

> Q:Electron 托盘应用,用户点退出退不掉(或者点一次窗口和托盘都消失了但进程还在),为什么?
>
> A:典型的是 close 拦截与退出意图标记的顺序问题。`app.quit()` 是同步发起退出流程,会立刻触发窗口 close 事件;如果此时 `isQuitting` 仍为 false,close 里的 `preventDefault()` 会中止退出。若 `before-quit` 里已经执行了 `tray.destroy()`,用户就失去了再次退出的入口,应用变成僵尸状态。正确做法是「先设 isQuitting = true,再调 app.quit()」,并在 before-quit 中兜底设置标记。

### 如果规模扩大 10 倍

- 托盘菜单项从 2 个到 20+(切换工具、全局快捷键配置、开机自启)→ 需要动态构建菜单 + 菜单模板模块化
- 多窗口场景:每加一个窗口就多一份「关闭是隐藏还是销毁」的策略决策 → 需要统一的窗口管理模块(WindowManager),把 close 拦截策略配置化
- 全局快捷键增多 → 冲突检测与用户可配置化

---

## 复盘:阶段 4

### 本次核心机制

- **Stream 分块读取**:`createReadStream` + `highWaterMark`,内存占用从 O(文件大小) 降到 O(块大小)
- **for await 自动背压**:读一块 → 等处理完 → 再读下一块,内存恒定不堆积
- **Worker Threads 卸载 CPU**:Base64 编码搬到独立线程,主线程只做调度
- **Worker 请求-响应配对**:递增 taskId + `Map<id, resolve>`,应对异步乱序返回
- **IPC 两种模式**:invoke/handle(一问一答)vs webContents.send / ipcRenderer.on(单向推送)
- **进度节流**:最短 100ms 一次,防止 IPC 风暴
- **订阅清理契约**:Preload 的 `onXxx` 必须返回 unsubscribe 函数,组件在 `useEffect` 清理里调用
- **分块边界对齐**:Base64 的 3 字节分组语义,块大小必须是 3 的倍数(Bug-003)
- **资源确定性释放**:`finally { await worker.terminate() }`

### 为什么这样设计

- 大文件有**两个**独立瓶颈:内存(读进来撑爆)和 CPU(编码卡界面)。只解决一个都会失败 → 组合拳
- 异步 I/O 解决「等待」不解决「计算」。编码是纯 CPU 计算,`await` 它一样占用主线程 → 必须 Worker
- Main 主线程是所有窗口的公共资源,一旦被阻塞,整个应用(菜单、托盘、IPC)全部无响应,比 Renderer 卡死严重得多 → 计算必须离开 Main
- 进度是「持续状态」而非「单次结果」,invoke 的语义承载不了 → 用推送模式

### 哪些代码可以交给 AI

- `base64-worker.ts` 的 Worker 骨架(message 监听 + postMessage)
- `BigFileBase64Tool.tsx` 的进度条 UI、计时器、统计展示
- Preload 的类型定义与 unsubscribe 包装写法
- vite.config.ts 里 Worker entry 的构建配置

### 哪些知识必须自己掌握

- Stream 分块为什么能解决内存问题(不是「快」,是「占用恒定」)
- 「异步 ≠ 不卡」:异步解决等待,计算必须离开主线程
- Worker 该开在 Main 还是 Renderer(数据流最短原则)
- 进度为什么不能用 invoke 返回
- 订阅必须清理,否则监听器累积
- **分块编码的边界对齐约束(块大小必须是 3 的倍数)** —— 阶段 4 最硬的技术约束
- Worker 是独立运行单元,必须同步登记到构建配置

### 最容易出现的 3 个 Bug

1. **块大小不是 3 的倍数**(Bug-003):中间块带 padding,拼接后解码器提前终止 → **静默数据损坏**,不报错、进度正常、膨胀率正常,数据丢失 71%
2. **Worker 未 terminate**:每次调用泄漏一个 OS 线程,内存与 CPU 双双上涨
3. **订阅未清理**:听众累积,一次进度推送触发 N 次回调;组件卸载后仍持有旧 state 引用(stale state)

**另有两个易错点(非 Bug 但强相关)**:
- **Worker 忘加构建 entry**:`dist-electron/base64-worker.js` 不生成,`new Worker()` 抛 Cannot find module
- **进度节流缺失**:小分块场景会推上千次 IPC,把通道打满

### 一个性能风险

- **返回值仍是完整 Base64 字符串**:GB 级文件时,字符串本身就撑爆内存 —— 分块读取省下的内存,在最终拼接那一步又还回去了。终极方案是「边编码边落盘」

### 一个安全风险

- **Worker 路径可控性**:`new Worker(join(__dirname, 'base64-worker.js'))` 在开发阶段路径固定是安全的;但如果未来支持「插件化 Worker」(从用户目录加载),路径就必须白名单校验,否则等于任意代码执行入口

### 一个面试问题

> Q:Electron 里处理一个 1GB 文件并转 Base64,你会怎么做?为什么?
>
> A:核心是两个瓶颈、两个武器。
> ① **内存**:不能用 `fs.readFile` 一次读入(1GB 进内存 + Base64 后 ~1.37GB,主进程直接 OOM)。用 `createReadStream` 配合固定大小的 `highWaterMark` 分块读,配合 `for await` 做背压,内存占用恒定为「一块大小 + 一块编码结果」。
> ② **CPU**:Base64 编码是纯计算,跑在主线程会让整个应用(所有窗口、菜单、托盘、IPC)全部冻结 —— 比渲染进程卡死严重得多。必须把编码搬到 Worker 线程,主线程只做「读一块 → postMessage → 收结果 → 推进度」的调度。
> ③ **进度**:进度是持续状态,invoke/handle 是一问一答,承载不了,必须用 `webContents.send` + `ipcRenderer.on` 单向推送,并且要节流。
> ④ **边界**:Base64 是 3 字节→4 字符,分块大小必须是 3 的倍数,否则每个中间块末尾的 padding 会让解码器提前终止 —— 这是静默数据损坏,不报错但数据全废。必须加断言。

### 如果规模扩大 10 倍

- **从「转 Base64」到「转 100 种格式」**:Worker 内的编码逻辑要抽象为「任务处理器」,一个 Worker 池按需分发不同类型的任务
- **Worker 从「一任务一线程」到「线程池」**:频繁创建销毁 Worker 有成本(每线程 ~几十 MB 栈空间),需要复用
- **从「一次一个文件」到「批处理」**:需要任务队列 + 并发上限 + 取消机制
- **从「返回字符串」到「流式落盘」**:GB 级文件必须边编码边写文件,不能把结果整体留在内存
- **进度节流参数需要自适应**:不同文件大小下固定 100ms 节流的效果差异很大

---

## 复盘:阶段 2

### 本次核心机制

- **IPC 数据流三层**:IPC 管道(ipcMain/ipcRenderer)+ Preload 桥(contextBridge)+ Main handler(ipcMain.handle)
- **handle/invoke 配对**:channel 名一致,返回 Promise,双向通信
- **零入参架构**:方案 2 把选文件 + 读文件合并,Renderer 不传 path,零攻击面
- **Buffer 跨 IPC**:Main 的 Buffer 自动序列化为 Uint8Array,Renderer 用 FileReader 转 Base64
- **纵深防御**:方案 2 防路径穿越 + Main 守文件大小边界

### 为什么这样设计

- Renderer 必须渲染不可信数据,不能直接拥有 Node → 必须 IPC
- 方案 2 零入参 > 方案 1 传 path + 校验 → 攻击面从「校验 path」降到「零」
- Preload 只做转发不做业务 → 职责单一,易审计
- channel 用 `tool:` 前缀 → 后续工具增多不会冲突

### 哪些代码可以交给 AI

- Base64Tool.tsx 的 UI + FileReader 逻辑
- preload.ts 的类型定义和 exposeInMainWorld 调用
- App.tsx 的侧边栏扩展

### 哪些知识必须自己掌握

- ipcMain.handle / ipcRenderer.invoke / contextBridge 三者职责与配对关系
- 方案 1 vs 方案 2 的安全性差别(零入参 = 零攻击面)
- 纵深防御:Preload + Main 两层校验的职责分工
- channel 命名规范(`tool:` 前缀分组)
- handle/invoke vs on/send 的选择

### 最容易出现的 3 个 Bug

1. **channel 名不一致**:ipcMain.handle 的 channel 与 ipcRenderer.invoke 的 channel 拼写不一致 → 调用永远 pending,不报错
2. **Buffer 跨 IPC 变 Uint8Array**:Main 返回 Buffer,Renderer 拿到的是 Uint8Array,直接 btoa 会失败(btoa 只接受 string)
3. **dialog 在 app ready 前调用**:dialog.showOpenDialog 必须在 app ready 后,否则行为不可预期

### 一个性能风险

- 10MB 文件全量读入内存 + Base64 转换,内存占用约文件大小 × 1.37(Base64 膨胀率)。100MB 文件会占 ~137MB 内存。阶段 4 用 Stream 改造

### 一个安全风险

- 当前方案 2 天然安全(零入参),但如果后续加「输入 path 读文件」的需求(比如最近打开的文件列表),必须加 path 白名单校验 + resolve 后比对,不能直接 fs.readFile(用户传的 path)

### 一个面试问题

> Q:Electron 的 IPC 有哪几种?handle/invoke 和 on/send 有什么区别?什么时候用哪个?
>
> A:主要两种:① handle/invoke 双向通信,返回 Promise,适合「请 Main 干活并拿结果」② on/send 单向通信,不返回值,适合「通知」。需要返回值的场景用 handle/invoke,纯通知用 on/send。现代 Electron 推荐尽量用 handle/invoke,因为 Promise 风格更安全(不依赖回调顺序)

### 如果规模扩大 10 倍

- IPC handler 从 1 个到 50+:集中注册不可持续 → 分模块注册(每个工具一个 ipc 模块)
- channel 命名冲突概率增大 → `tool:base64:read` 这种二级前缀
- Preload 暴露 50+ API → 单文件不可持续 → 按工具拆分暴露面
- 类型安全:手写 channel 名容易拼错 → 引入类型安全 IPC(阶段 2 进阶)

---

## ADR-006:阶段 5 插件化扩展架构

**日期**:2026-10-08

### 背景

阶段 4 结束时,项目有 4 个工具但 [src/App.tsx](../src/App.tsx) 仍是 if/else 硬编码 —— **每加一个工具要改两处**(侧边栏按钮 + 渲染分支),Main 端每加一个需 Node 能力的工具也要多注册一个 handler。加第 5 个工具改 2 处,加第 50 个还是改 2 处,而 App.tsx 会涨到 300 行。

同时 [electron/preload.ts](../electron/preload.ts) 把**所有**能力一次性 `exposeInMainWorld` —— 包括 JSON Formatter 这种完全不需要 Node 能力的工具,也能调到 `bigBase64()`。**这违反了最小权限原则。**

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

## 架构演进路线

| 版本 | 架构 | 触发条件 |
|------|------|---------|
| V0 | 单窗口 + 单工具 if/else 渲染 | 阶段 1 最小实现 |
| V1 | 4 工具 + if/else 渲染(实际停留在 V0 形态) | — |
| V2(当前) | **工具契约 + 注册表 + 路由切换 + 能力注入** | 工具数 ≥ 3(阶段 5) |
| V3 | 插件化(运行时动态加载工具)+ 权限强制 | 工具数 ≥ 10 或需第三方扩展 |
| V4 | 跨模块通信 + 事件总线 | 工具间需协作 |
| V5 | 共享渲染进程 / 工具进程 | 内存压力大或后台任务多 |

**对应实际进度**:
- V0:阶段 1(JSON Formatter 单工具)
- V1:阶段 2-4(工具增至 4 个,但 App.tsx 仍是 if/else,「注册表」尚未实现)
- **V2:阶段 5(本次)—— 工具契约 `ToolModule` + 单一数据源注册表 + 能力注入 + Main 三层权限校验**
- 阶段 4 已提前引入「后台线程」概念(Worker),对应 V5 的一部分

---

## 复盘:阶段 5 插件化扩展架构

### 核心机制

| 机制 | 要点 |
|---|---|
| 工具契约(双向合同) | `ToolManifestEntry{meta, permissions}` 声明「工具需要什么」+ `ToolContext` 注入「框架提供什么」。两者缺一不可,单向声明 = 权限系统废纸 |
| 单一数据源 | `shared/tool-manifest.ts` 是纯数据,Main 和 Renderer 各自 import。编译期类型校验保证两端一致,不靠运行时同步 |
| 声明与实现分离 | `TOOL_MANIFEST`(纯数据,共享)与 `TOOL_COMPONENTS`(React 组件,仅 Renderer)分离。共享文件里绝不能出现 React 组件(Main import 会崩) |
| ctx 裁剪 | `buildContext(permissions)` 按 permissions 决定注入哪些能力。permissions=[] → ctx={} ;permissions=["fs:read"] → ctx={fs:{...}} |
| Main 三层权限校验 | ① 通道存在性(未声明权限的工具对应 handler 不注册)② 来源校验(`event.sender` 运行时注入)③ 入参校验(路径/大小/格式纵深防御) |
| 通道命名规则 | `tool:{toolId}:{permission}` 三段式。每段含义:tool=前缀分组 / toolId=调用方 / permission=权限标识(能力类别,不是 API 名) |
| 审计函数 | `auditPermissions()` 在 Main 启动时打印每个工具的权限声明 + 反查(某权限被哪些工具使用)。`auditRegistry()` 在 Renderer 模块加载时检查清单 id 与组件映射一致性 |

### 为什么这样设计

1. **插件契约是双向合同** —— 只声明「工具需要什么」(单向)的插件系统,工具会绕过框架直接调底层 API,权限系统变成废纸。必须同时定义「框架向工具注入什么」(ctx),permissions 才能真正决定「注入什么」
2. **单一数据源避免不同步** —— 两份清单会出现「UI 显示有权限、Main 校验说没权限」这类极难排查的 Bug。共享纯数据文件让 TypeScript 编译期保证一致
3. **ctx 必须在 Renderer 组装** —— IPC 传数据(结构化克隆)传不了函数。ctx.fs.selectAndReadFile 这个对象必须存在于使用它的内存里。这不是选择,是技术约束
4. **权限标识来自框架不来自入参** —— 入参里的 toolId 可任意伪造;通道本身的存在性(未注册=不存在)和 `event.sender`(运行时注入)才是可信身份来源
5. **permissions 在 A 阶段也立即有价值** —— 把散落在实现里的隐式事实变成集中的显式声明,可查询=可自动化。改通用机制时一行 filter() 拿到影响面,不用翻源码考古

### AI 可写哪些(boilerplate)

- 契约类型定义(interface/type 声明)
- 工厂函数实现(makeFsApi/makeSystemApi/makeWindowApi)
- App.tsx 注册表驱动渲染(TOOL_MANIFEST.map + TOOL_COMPONENTS[id])
- auditPermissions/auditRegistry 审计函数
- tsconfig include 路径调整

### 必须掌握哪些(架构判断)

- **插件契约为什么是双向的** —— 单向声明的权限系统必然被绕过
- **meta 和 component 为什么必须分开** —— 消费者与加载时机不同,混在一起会导致启动时全量加载
- **ctx 为什么必须在 Renderer 组装** —— IPC 传不了函数,对象必须在使用者内存里
- **权限标识为什么不能来自入参** —— 被校验方提供的身份信息不可信
- **permissions 为什么在 A 阶段也值得写** —— 隐式→显式、可查询=可自动化、成本差判据
- **权限裁剪的真正价值取决于能否绕过** —— 阶段 5 是工程纪律,阶段 7 才是安全防线

### 3 个易错 Bug

1. **权限裁剪失效(Bug-004 实战)** —— 把 buildContext 的条件判断注释掉改为无条件注入。**界面不崩溃不报错**,只是悄悄给了所有工具全部能力。最危险的 Bug 是「静默成功」的 Bug
2. **共享文件里放 React 组件** —— `shared/tool-manifest.ts` 里 `import { JsonFormatter }` 会导致 Main bundle 拉入 React + 浏览器 API,Node 环境直接报错。共享的只有元数据
3. **ctx 组装放 Main** —— 混淆「谁拥有能力」(Main 实现 dialog/fs)和「谁持有对象」(ctx 必须在 Renderer 内存里)。IPC 传不了函数

### 1 个性能风险

- **全量 import 组件** —— `TOOL_COMPONENTS` 把 4 个 React 组件全量 import。工具增至 50 个时,启动会拖慢。阶段 7 在 `TOOL_COMPONENTS` 映射处插入 `React.lazy()` 做按需加载

### 1 个安全风险

- **Renderer 理论上可绕过 ctx 直调 window.electronAPI** —— contextIsolation 阻止了 Renderer 拿到 ipcRenderer,但 Preload 暴露的 electronAPI 仍是全量的。阶段 5 的 ctx 裁剪是「工程纪律」不是「安全防线」;阶段 7 第三方插件拿不到 electronAPI 时,ctx 才是真正的安全边界

### 1 个面试题

> 「Electron 应用里,如何让第三方插件只能调用它声明过的系统能力?」
>
> 答题要点:① 插件契约双向合同(声明 permissions + 框架注入 ctx)② ctx 按 permissions 裁剪,未声明的能力不注入 ③ Main 侧三层校验:通道不注册 + event.sender 来源校验 + 入参纵深防御 ④ 身份标识来自框架注入不来自入参 ⑤ contextIsolation 阻止插件拿到 ipcRenderer,ctx 是唯一能力来源 ⑥ 阶段 5(编译时注册)只是声明,阶段 7(运行时加载)才真正强制

### 规模扩大 10 倍

- 工具 50 个:`TOOL_MANIFEST` 拆分为多文件按类目组织;`TOOL_COMPONENTS` 全量 import 拖慢启动 → `React.lazy()` 按需加载;侧边栏需分组/搜索
- 开放第三方插件:A→B 迁移(运行时加载)+ 沙箱隔离 + 权限弹窗授权 + 签名校验;permissions 从「声明」升级为「运行时强制」
- Main handler 按能力重组命名空间(`ctx:fs:*` / `ctx:sys:*`),引入统一校验中间件而非逐个手写
- 跨模块通信 → 事件总线(V4 架构演进)

---

## 复盘:阶段 6 工程化与发布

> 阶段 6 的复盘此前一直空着(6-5 测试被用户决定跳过)。补在这里,压缩记录。

### 核心机制

| 机制 | 要点 |
|---|---|
| 打包产物结构 | `electron-builder` 把 `dist/**` + `dist-electron/**` 打进 `app.asar`。asar 是归档不是压缩,读取时整块映射,所以**路径写法从"项目根目录"变成"app.getAppPath()"** |
| dev / prod 双形态 | dev 用 `loadURL("http://localhost:5173")` 走 HMR;prod 用 `loadFile()` 读 asar 内 `dist/index.html`。两者**不是同一份运行环境**,任何只在 dev 验证过的结论都不可信 |
| 日志落盘 | `electron-log` 的 `transports.file` + 显式 `resolvePathFn`。写失败它会 `emit("error")` 然后**什么也不做** —— 必须自己挂 error 监听 + 事后 `existsSync` 核对 |
| 崩溃报告 | `crashReporter.start()` 必须在 `app.whenReady()` 之前;`crashDumps` 是 Crashpad 的**数据库根目录**(里面有 `reports/`、`pending/`),不是"存 dmp 的文件夹" |
| 自动更新四段 | 检查(`latest.yml`)→ 下载(`files[].sha512` 校验)→ 退出时安装(`autoInstallOnAppQuit`)→ 下次启动告知(`update-applied` 痕迹) |
| 更新清单 | `latest.yml` 的消费者是**代码不是人**:必需 `version` / `files[]{url,sha512,size}` / `path` / `releaseDate` |
| 告知四点 | A 下载完成 · B 退出前询问 · C 下次启动告知已更新 · D 托盘常驻标记。四点是**四条不同的退出路径**,少一个就有一条路径上的用户不知情 |

### 为什么这样设计

1. **必须自己验落盘,不能信库的返回值** —— electron-log 写文件用 `writeFileSync` 包 try/catch,失败只 `emit("error")`。没有监听者时异常被彻底吞掉,应用"看起来一切正常"。Bug-008 就是这样静默了整整一个阶段
2. **`app.getName()` 不是 `productName`** —— 只配了 `build.productName`、没配顶层 `productName` 时,`userData` 目录名取的是 `package.json` 的 `name`。猜路径必错,只能读 `app.getPath()`
3. **sha512 防的是"损坏",不是"篡改"** —— 哈希在同目录的 `latest.yml` 里。能改 `latest.yml` 的人能同时改哈希。真正的来源可信只有 HTTPS + 代码签名(以及 macOS 的公证)
4. **`allowPrerelease = true` 会把 `allowDowngrade` 自动改回 true** —— 任何"关闭降级"的防线都必须在设置完 prerelease 之后重新设一遍
5. **dev 下 `checkForUpdates()` 是空操作(T.同 obj)** —— 内部闸门 `if (!app.isPackaged && !forceDevUpdateConfig) return false`,而且它 `resolve(null)` 不 reject。所以"点了没反应"不是 UI 问题

### AI 可写哪些(boilerplate)

- `electron-builder` 配置块(nsis / files / publish 字段)
- 托盘菜单构建、状态机与状态→菜单的映射
- 日志模块的预检/回退/错误监听骨架
- 本地更新源的静态文件服务器

### 必须掌握哪些(架构判断)

- **为什么"写成功了"必须自己确认** —— 静默失败是这一阶段的主线(Bug-008 / Bug-011 / Bug-013 全是同一类)
- **dev 与 prod 为什么必须分别验证** —— 加载方式、路径基准、`app.isPackaged`、更新闸门、依赖条件解析(browser 字段)全都不同
- **自动更新的信任边界在哪** —— 谁控制更新源 URL,谁就拥有所有用户机器上的代码执行权
- **版本号是协议不是名字** —— 撞车会导致 `update-available` 永不触发,且报错信息极具误导性

### 3 个易错 Bug

1. **Bug-008 日志静默失败(实战)** —— `%APPDATA%` 写入 EPERM,electron-log 吞掉异常。应用"活着、没日志、没报错"。修法不是"换个路径",而是**允许写不进去,但不允许不吭声**:预检 → 回退 → 大声报错 → 事后核对
2. **Bug-009 `electron-log/renderer` 进了 Main 进程** —— `package.json` 的 `exports` 里有 `"browser"` 条件,Vite 默认 `resolve.conditions` 含 `browser`,于是 `import log from "electron-log"` 在 Main 里拿到的是 Renderer 实现 → `log.transports` 为 undefined → `TypeError: Cannot set properties of undefined`。修法:显式 `import log from "electron-log/main"`
3. **Bug-012 版本号撞车** —— `package.json` 已经是 0.1.1,更新源也是 0.1.1,日志只说 `not available (latest version: 0.1.1, downgrade is disallowed)`。真因是"两边一样",报错却指向"降级"

### 1 个性能风险

- **更新包全量下载** —— 78 MB 的 NSIS 安装包每次都整包下载。electron-builder 已生成 `.blockmap`(差分基础),但 `generic` 源 + 默认配置下走的是全量。规模上去后必须换到支持差分下载的 provider,否则每次更新都是一次带宽峰值

### 1 个安全风险

- **自动更新通道 = 远程代码执行通道** —— 攻击者只要能让客户端请求到他的 `latest.yml`,就能让全体用户装上他的安装器;而"app 自己发起"的安装行为杀软通常不拦、用户完全无感。sha512 只保证"包没坏",不保证"包是我的"。真正的防线是 HTTPS + 代码签名(代价:未签名会吃 SmartScreen 警告)

### 1 个面试题

> 「你的 Electron 应用要自动更新。用户反馈"点了检查更新没反应",你怎么查?」
>
> 答题要点:① 先分清"没请求"还是"请求失败" —— 看 `main.log` 有没有 `checking-for-update` ② 常见静默点:`isUpdaterActive` 闸门未过(dev 且 `forceDevUpdateConfig` 未设,内部 `resolve(null)` 不 reject)③ 更新源 404/端口未监听 → `ERR_CONNECTION_REFUSED` ④ 版本号撞车 → `not available` 且报错指向 downgrade 具有误导性 ⑤ `autoDownload=false` 时不会有下载日志,是设计不是失败 ⑥ 结论必须落到日志行,不能落到"再点一次试试"

### 规模扩大 10 倍

- 更新必须分渠道(稳定/测试)+ 灰度比例,而不是所有客户端看同一份 `latest.yml`
- 全量 → 差分(`.blockmap` + 支持 range 的源),否则每次发版都是带宽峰值
- 多平台(win/mac/linux)各自的签名与公证流水线,CI 内完成而不是手工
- 日志需要轮转与采样上限,否则长期运行的应用会把磁盘写满

---

## 复盘:阶段 7 性能与架构演进

### 核心机制

| 机制 | 要点 |
|---|---|
| 四段埋点 | `whenReady` → `did-start-loading` → `dom-ready` → `ready-to-show` → Renderer 首帧。**先用 3 个点把"总耗时"切成 4 段**,瓶颈立刻现形 |
| 测量环境必须标注 | 同一应用:dev 首帧 2948ms / 打包冷启 1786ms / 打包热启 ~1150ms。差出来的 ~1.8s 全是 dev server 的「按需转换 + 每模块一请求」成本,生产里不存在 |
| 感知优化 ≠ 耗时优化 | 「底色同源」(原生窗口底色 + 页面 CSS 底色都取同一个值)把 130ms 白屏变成深色空窗。**总耗时一秒没减** |
| 天花板计算 | 拆包前先算:React+ReactDOM 生产版 135.4 KB,占旧首包 88.8% ⇒ 拆工具的上限就是 11.2%。先算上限,再决定值不值得做 |
| 按需拆包 | `React.lazy(() => import())` + `Suspense` + `ErrorBoundary`。首包 152.5 → 145.04 KB(−4.9%),耗时不变(预期内) |
| 懒加载引入新失败面 | 静态 import 时"chunk 读不到"根本不存在;懒加载凭空造出来了 ⇒ 必须配错误边界 + 构建期守卫 |
| `file://` 下的动态 import | 生产用 `loadFile()`,origin 为 `null`。静态 `<script type="module">` 能跑,**动态 import 走的是模块加载器另一条路径**,必须实测 |

### 为什么这样设计

1. **不改测量粒度就不知道改谁** —— 从"启动慢"到"② 段 400ms 占大头",只加了 3 个埋点。优化前找不到目标,几乎总是测量粒度不够,而不是没想到办法
2. **必须做 dev / 打包对照才能定基线** —— 拿 dev 数字当基线,后面会花大力气优化一个生产里不存在的问题
3. **一次只改一件事,并诚实地记录"没变快"** —— 底色同源那次必须记为「感知优化」。否则一个月后回看,会误以为启动已经优化过一轮,从而不再去找真正的 400ms
4. **区间不稳定的事件不能当开关用** —— `ready-to-show → React 首帧` 实测 124/140/127ms 与 25/113ms,同一份代码差异巨大且无规律。只能用来诊断,不能用来做逻辑判断("等够 130ms 再显示")
5. **验收标准要在动手前写死** —— 这次验收标准是「首包与工具数量解耦」,不是「启动变快」。事先写清楚,事后才不会被数字带偏
6. **改造引入新失败面,就要同时引入新兜底** —— 错误边界和守卫脚本是这次改造的**配套零件**,不是额外的好心

### AI 可写哪些(boilerplate)

- 埋点函数(`perfMark`)与 `performance.now()` 差值计算
- `React.lazy` 映射的改写、`Suspense` / `ErrorBoundary` 样板
- `scripts/check-code-split.mjs` 这类对账脚本
- 打包、跑 exe、抓日志的一次性探针

### 必须掌握哪些(架构判断)

- **先分清"感知"与"耗时"** —— 大多数"启动优化"其实只挪动了第一帧,没减少工作量
- **先算天花板再动手** —— 88.8% 是 React,所以拆工具的上限是 11.2%。不算就会做完才发现只省了 5%,还说不清是不是做错了
- **dev 数字不是基线** —— 所有性能结论都要标明测量环境
- **改造的配套兜底要同步设计** —— 懒加载配边界和守卫;任何"新增的运行时失败点"都必须有对应的报警路径
- **感知不能替代测量** —— "我感觉不出来闪烁"不是证据。人眼阈值 ~100ms,而这里挡住的是个位数毫秒的本地读;要证据就取 `performance.getEntriesByType("resource")` 的 `duration`

### 3 个易错 Bug

1. **Bug-015 底色只在 CSS 里改**(实战) —— 只改了 `styles.css` 的 `body` 底色,原生窗口在 React 挂载前显示的是 `BrowserWindow` 的默认白底,130ms 白屏照旧。**两个底色分属两个世界**(原生窗口 / 页面 CSS),必须同源,且值要有单一来源(`shared/theme.ts`)
2. **E-003 `tsc --noEmit` 与项目引用打架** —— 渲染层 tsconfig 引用 `tsconfig.node.json`,`node` 那份是 emit 配置。先 `--noEmit` 跑渲染层会报 `TS6305`(引用的项目还没构建)。**正确顺序**:先 `tsc -p tsconfig.node.json`(emit),再 `tsc -p tsconfig.json --noEmit`
3. **漏写 `lazy` 会静默回到首包** —— 编译通过、运行正常、没有任何提示,唯一症状是首包悄悄变大。**只能靠构建期对账脚本**(`scripts/check-code-split.mjs`)抓,已接进 `build` / `build:electron` / `build:win`

### 1 个性能风险

- **② 段那 400–443ms 是 React 的入场费** —— 首包 93% 是 React+ReactDOM。按需拆包把首包降到 145 KB,但对这一段几乎无效。要真正下降只有两条路:① 换更小的运行时(Preact/原生,代价是改 API 与生态)② 承认它,改用骨架屏把"可见"提前到 bundle 解析之前(仍是感知优化)。**不换框架就降不下来,这一点必须先说清楚,不能靠继续拆包假装在优化**

### 1 个安全风险

- **懒加载的 chunk 成了新的可替换目标** —— 静态 import 时全部代码都在一个 bundle 里,篡改需要改主文件;拆包后每个工具是一个独立文件,理论上只需替换其中一个小文件。当前因为都在 `app.asar` 内、受安装包签名保护而可控,但一旦将来支持"从网络加载工具模块",这条路径就是新的代码注入面

### 1 个面试题

> 「你的 Electron 应用首屏 bundle 152 KB,其中 88.8% 是 React。老板说"启动太慢,优化一下"。你怎么做?」
>
> 答题要点:① 先测量、再动手 —— 分段埋点(`whenReady`/`did-start-loading`/`dom-ready`/`ready-to-show`/首帧),拿到打包版基线(不能用 dev 数字)② 先算天花板 —— 88.8% 是框架,只拆业务代码上限就是 11.2%,当场就能判断这个方向值不值 ③ 区分感知优化与耗时优化 —— 底色同源/骨架屏只挪动第一帧 ④ 真要降 400ms 只有"换更小的运行时"或"减少首屏执行量"两条路,得明确代价 ⑤ 任何优化都要有验收标准,且事先写死(这次是"首包与工具数解耦"而非"变快") ⑥ 结论必须落在数字上,"感觉快了"不算

### 规模扩大 10 倍

- 工具 50 个:懒加载已就位,首包不随工具数增长;但需要按类目预取(鼠标悬停/空闲时段 `import()`)以消除切换时的个位数毫秒空窗
- 首包要再降就得动框架层:Preact(`preact/compat`)或 islands/SSR 式首屏。这是独立立项,不是顺手改
- 埋点升级:从"打日志"到上报(p50/p95 分位数),并把"启动耗时"纳入 CI 门禁(超过基线 N% 就失败)
- 构建期守卫扩展:除 chunk 数对账,再加"首包体积预算"硬门禁与逐 PR 的体积 diff 评论

---
