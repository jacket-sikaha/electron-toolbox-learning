# 工具契约

本文定义当前工具与框架之间的双向契约。工具声明自己是谁、需要什么权限，框架按声明提供能力和 IPC 通道。

本文属于规范层，跟随当前代码更新。契约变化时同步更新本文和 ADR。历史决策见 [decisions.md](decisions.md) 的 ADR-006、ADR-007、ADR-008、ADR-013，阶段实现见 [architecture.md](architecture.md)，学习进度见 [knowledge-map.md](knowledge-map.md)。

## 一、这份文档解决什么问题

阶段 4 结束时，工具切换和渲染都写在 `apps/desktop/src/App.tsx` 里。每加一个工具要同时修改侧边栏按钮和渲染分支。Preload 也一次性暴露全部能力，JSON Formatter 能调到不需要的文件读取接口。

阶段 5 引入工具清单、能力上下文和组件映射。当前实现又增加了 `React.lazy` 按需加载、注册表一致性检查，以及 `git-proxy` 的条件 IPC 注册。

| 问题 | 当前答案 |
|---|---|
| 工具怎么被框架发现 | `apps/desktop/shared/tool-manifest.ts` 中的 `TOOL_MANIFEST` |
| 工具怎么被渲染 | `apps/desktop/src/tools/index.ts` 中的 `TOOL_COMPONENTS` |
| 工具怎么拿到能力 | Renderer 根据 `permissions` 组装并裁剪 `ctx` |
| 清单和组件怎么保持一致 | `auditRegistry()` 双向检查 id，构建脚本检查代码分包 |
| 工具不越权的边界在哪里 | Main 是否注册对应 IPC 通道，以及 handler 的入参校验 |

## 二、工具声明

`apps/desktop/shared/tool-manifest.ts` 只放纯数据和纯函数，Main 与 Renderer 都导入这一份文件。

```ts
export type Permission =
  | "fs:read"
  | "sys:info"
  | "window:hide"
  | "git:proxy"
  | "clipboard"
  | "net";

export interface ToolMeta {
  id: string;
  name: string;
  icon: string;
  order: number;
}

export interface ToolManifestEntry {
  meta: ToolMeta;
  permissions: readonly Permission[];
}
```

当前工具清单：

| 工具 id | 名称 | permissions | 能力说明 |
|---|---|---|---|
| `json-formatter` | JSON Formatter | `[]` | 纯 Renderer 逻辑，不需要 Node 能力 |
| `base64` | Base64 工具 | `["fs:read"]` | 通过系统对话框选择并读取 10MB 以内的文件 |
| `big-base64` | 大文件 Base64 | `["fs:read"]` | 通过系统对话框选择大文件，流式转换并在 Worker 中编码 |
| `system-info` | 系统信息 | `["sys:info", "window:hide"]` | 读取系统信息，隐藏当前窗口到托盘 |
| `git-proxy` | Git 代理 | `["git:proxy"]` | 查询、启用、恢复 git 全局 HTTP 代理 |

`clipboard` 和 `net` 是预留权限，目前没有工具声明，也没有对应能力实现。`getToolsUsingPermission(permission)` 可以查询某个权限影响哪些工具。

共享清单不包含 React 组件。组件映射只存在于 Renderer：

```ts
// apps/desktop/src/tools/index.ts
const GitProxyTool = lazy(() =>
  import("./GitProxyTool").then((m) => ({ default: m.GitProxyTool }))
);

export const TOOL_COMPONENTS: Record<string, ComponentType<ToolProps>> = {
  "json-formatter": JsonFormatter,
  base64: Base64Tool,
  "big-base64": BigFileBase64Tool,
  "system-info": SystemInfoTool,
  "git-proxy": GitProxyTool,
};
```

Main 导入共享清单时只得到纯数据，不会把 React、样式或浏览器 API 拉进主进程产物。`TOOL_COMPONENTS` 使用 `React.lazy`，每个工具生成独立 chunk。`auditRegistry(manifestIds)` 检查清单与组件映射是否双向一致，`apps/desktop/scripts/check-code-split.mjs` 在构建阶段检查分包结果。

## 三、ToolContext 契约

工具组件只通过 `ctx` 使用框架能力，不直接调用 `ipcRenderer`。直接调用会暴露通道名，也会绕过权限裁剪，通道改名时还会让工具实现全部失效。

```ts
// apps/desktop/src/tools/types.ts
export interface ToolContext {
  fs: {
    selectAndReadFile(): Promise<FileContent | null>;
    bigBase64(onProgress: (p: Base64Progress) => void): Promise<BigBase64Result | null>;
  };
  system: {
    getInfo(): Promise<SystemInfo>;
  };
  window: {
    hide(): Promise<void>;
  };
  gitProxy: {
    status(): Promise<GitProxyStatus>;
    enable(rawAddress: string): Promise<GitProxyStatus>;
    disable(): Promise<GitProxyStatus>;
  };
}

export interface ToolProps {
  ctx: Partial<ToolContext>;
}
```

`CONTEXT_PERMISSION_MAP` 把能力命名空间映射到权限名：`fs` 对应 `fs:read`，`system` 对应 `sys:info`，`window` 对应 `window:hide`，`gitProxy` 对应 `git:proxy`。

`apps/desktop/src/tools/context-factory.ts` 中的 `buildContext(permissions)` 按权限组装上下文。没有声明的能力不会出现在返回对象上。JSON Formatter 得到空对象。Base64 和大文件 Base64 只得到 `fs`。系统信息工具得到 `system` 和 `window`。Git 代理工具只得到 `gitProxy`。

`bigBase64(onProgress)` 在同一次调用内订阅并退订进度事件。调用结束时 `finally` 会执行退订，工具组件不需要自己保存清理函数。

`ctx` 是 Renderer 侧的视图裁剪，不是安全边界。Renderer 代码理论上仍能绕过 `ctx` 直接访问 `window.electronAPI`。真正的限制取决于 Main 注册了哪些通道，以及 handler 如何处理参数。

## 四、Main 侧边界

### 当前注册情况

`apps/desktop/electron/main.ts` 当前只对 `git-proxy` 使用条件注册。只有清单中存在 `git-proxy` 且声明 `git:proxy` 时，Main 才注册以下三个通道：

- `tool:git-proxy:git:proxy:status`
- `tool:git-proxy:git:proxy:enable`
- `tool:git-proxy:git:proxy:disable`

其余工具的 handler 目前仍无条件注册，包括 `tool:base64:fs:read`、`tool:big-base64:fs:read`、`tool:system-info:sys:info`、`tool:system-info:window:hide`。Main 当前没有实现 `event.sender` 来源校验。`context-factory.ts` 的注释提到 sender 校验，实际代码尚未落地。文档不把计划中的校验写成已实现的能力。

### 入参和操作范围

`git-proxy` 的 enable 通道只接受字符串。Main 把字符串交给共享的 `normalizeProxyAddress` 校验，不把地址拼进 shell 命令。

`apps/desktop/shared/git-proxy.ts` 是 Main、Preload、Renderer 共用的纯契约。它定义代理地址归一化、状态快照、模式和警告类型。地址规则如下：

- 支持纯端口，例如 `7890`。
- 支持 `host:port`，例如 `127.0.0.1:7890`。
- 支持带协议的地址，协议只能是 `http`、`https`、`socks4`、`socks5`、`socks5h`。
- 地址最长 512 个字符，不能包含空白，端口范围为 1 到 65535。

`apps/desktop/electron/git-proxy.ts` 只暴露三个域操作：`readGitProxyStatus`、`enableGitProxy`、`disableGitProxy`。Main 不暴露 `runCommand`、任意参数或工作目录。内部使用 `execFile("git", args)` 调用固定参数，不开启 shell，设置 `windowsHide`、8 秒超时和 1MB `maxBuffer`，并区分 git 不存在和超时。

工具只管理 git 全局 `http.proxy`。`https.proxy` 只作为 legacy 配置产生提示，不写入。状态文件位于 `app.getPath("userData")/git-proxy-state.json`，保存 `original`、`last`、`mode`。状态文件损坏时，Main 把它备份为 `.broken` 并产生 `state-recovered` 警告。启用前先读取原值，首次接管时保存 `original`。目标值已经相同时跳过写入。禁用时恢复到 `original`，值已经相同时同样跳过写入。

### 最小权限的现状

Renderer 的 `ctx` 裁剪限制了正常工具代码能看见的能力。Main 的条件注册只覆盖 `git-proxy`。其他 handler 仍是无条件注册，来源校验尚未实现。`auditPermissions()` 只记录日志，不构成运行时强制。

后续如果要把声明变成所有工具的物理边界，需要把其余 handler 改为按清单注册，并在 Main 增加 `event.sender` 校验。改动完成前，文档和代码都不能声称三层校验已经全部实现。

## 五、权限清单

```ts
export type Permission =
  | "fs:read"       // 通过系统对话框读取本地文件
  | "sys:info"      // 读取平台、CPU、内存和版本信息
  | "window:hide"   // 隐藏当前窗口
  | "git:proxy"     // 管理 git 全局 HTTP 代理
  | "clipboard"     // 剪贴板读写，预留
  | "net";          // 网络请求，预留
```

权限命名采用 `能力域:操作`。能力域对应 `ToolContext` 上的命名空间。当前四个能力域分别映射到 `fs:read`、`sys:info`、`window:hide`、`git:proxy`。

声明式权限有两个直接用途：

1. 集中管理。查看 `TOOL_MANIFEST` 就能知道每个工具声明了哪些系统能力。
2. 查询影响面。`getToolsUsingPermission("fs:read")` 返回 `["base64", "big-base64"]`，修改通用文件读取机制前可以先确认影响范围。

`auditPermissions()` 在启动时记录权限声明，帮助发现清单与代码的偏差。它只提供诊断信息，不阻止调用。

## 六、数据流

```text
Renderer
  App.tsx
    从 apps/desktop/shared/tool-manifest.ts 读取 TOOL_MANIFEST
    按 activeTool 找到当前工具的 permissions
    调用 buildContext(permissions) 得到裁剪后的 ctx
    从 TOOL_COMPONENTS 取 React.lazy 包装的组件
    把 ctx 传给工具组件

  工具组件
    调用 ctx.gitProxy.status()
    或调用 ctx.gitProxy.enable("127.0.0.1:7890")

  context-factory.ts
    通过 window.electronAPI.gitProxy 调用 Preload

Preload
  只转发固定方法
  不做 git-proxy 地址校验

Main
  TOOL_MANIFEST 中的 git-proxy 声明 git:proxy 时注册三个通道
  status 调用 readGitProxyStatus()
  enable 只接受字符串并调用 enableGitProxy()
  disable 调用 disableGitProxy()
  共享 normalizeProxyAddress 校验地址
  execFile 调用固定 git 参数，不开启 shell
  读写 git 配置和 userData 下的状态文件
```

`TOOL_MANIFEST` 是 Main 和 Renderer 共用的单一数据源。`ctx` 在 Renderer 本地组装，因为 IPC 只能传递可结构化克隆的数据，方法不能跨进程传递。

## 七、加一个新工具的检查项

1. 在 `apps/desktop/shared/tool-manifest.ts` 增加清单项，声明 id、名称、图标、顺序和权限。
2. 在 `apps/desktop/src/tools/` 增加工具组件，并在 `apps/desktop/src/tools/index.ts` 的 `TOOL_COMPONENTS` 中注册懒加载映射。
3. 如果增加新能力，在 `Permission`、`ToolContext`、`CONTEXT_PERMISSION_MAP` 和 `buildContext` 中同时补齐。
4. 在 Preload 暴露固定方法，在 Main 注册固定通道并校验入参。
5. 需要新 IPC 通道时，优先按清单条件注册，不要默认无条件注册。
6. 运行 `auditRegistry()` 相关检查和桌面端构建，确认清单、组件和代码分包一致。

## 八、自我检查

| 问题 | 答案 |
|---|---|
| 加一个新工具通常改哪里 | 修改共享清单和 Renderer 组件映射，必要时增加能力和 Main handler |
| 怎么保证清单与组件一致 | `auditRegistry()` 双向检查，构建脚本检查代码分包 |
| 为什么 `ctx` 不能在 Main 组装 | IPC 只能传数据，方法不能结构化克隆 |
| 为什么不用入参 `toolId` 做权限判断 | 调用方可以伪造 `toolId`，不能作为可信身份 |
| 当前 Renderer 的 `ctx` 裁剪能阻止恶意 Renderer 吗 | 不能，它是正常调用路径下的最小权限视图 |
| 当前 Main 对所有工具都按清单注册吗 | 不是，目前只有 `git-proxy` 按清单条件注册 |
| 当前 Main 有 `event.sender` 校验吗 | 没有 |
| 当前哪些权限只是预留 | `clipboard` 和 `net` |
| `git-proxy` 能执行任意命令吗 | 不能，只暴露 status、enable、disable 三个域操作 |
| 为什么单独共享 `git-proxy.ts` | Main、Preload、Renderer 需要同一套地址和状态契约 |
