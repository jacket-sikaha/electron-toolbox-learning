// 按工具 permissions 组装并裁剪 ctx（能力视图）。ctx 必须在 Renderer 创建：
// 方法无法跨 IPC 结构化克隆。Main 侧「未注册通道」才是权限的物理边界，
// 这里只是视图裁剪，属于纵深防御的一层。
import type { Permission } from "../../shared/tool-manifest";
import type {
  Base64Progress,
  BigBase64Result,
  FileContent,
  SystemInfo,
  ToolContext,
} from "./types";
import type { GitProxyStatus } from "../../shared/git-proxy";

/** preload 暴露的全量 API（ctx 的底层数据源） */
interface RawElectronAPI {
  selectAndReadFile(): Promise<FileContent | null>;
  getSystemInfo(): Promise<SystemInfo>;
  hideWindow(): Promise<void>;
  bigBase64(): Promise<BigBase64Result | null>;
  onBase64Progress(callback: (data: Base64Progress) => void): () => void;
  gitProxy: {
    status(): Promise<GitProxyStatus>;
    enable(rawAddress: string): Promise<GitProxyStatus>;
    disable(): Promise<GitProxyStatus>;
  };
  log: {
    info: (...args: unknown[]) => void;
    warn: (...args: unknown[]) => void;
    error: (...args: unknown[]) => void;
    debug: (...args: unknown[]) => void;
  };
  debugCrash: () => Promise<void>;
  debugUncaught: () => Promise<void>;
}

function rawApi(): RawElectronAPI {
  return (window as unknown as { electronAPI: RawElectronAPI }).electronAPI;
}

function makeFsApi(): ToolContext["fs"] {
  const api = rawApi();
  return {
    selectAndReadFile: () => api.selectAndReadFile(),
    bigBase64: (onProgress) => {
      // 订阅与退订在这一次调用内配对，工具组件不再自己管清理。
      const unsubscribe = api.onBase64Progress(onProgress);
      return api.bigBase64().finally(() => unsubscribe());
    },
  };
}

function makeSystemApi(): ToolContext["system"] {
  const api = rawApi();
  return { getInfo: () => api.getSystemInfo() };
}

function makeWindowApi(): ToolContext["window"] {
  const api = rawApi();
  return { hide: () => api.hideWindow() };
}

function makeGitProxyApi(): ToolContext["gitProxy"] {
  const api = rawApi();
  return {
    status: () => api.gitProxy.status(),
    enable: (rawAddress) => api.gitProxy.enable(rawAddress),
    disable: () => api.gitProxy.disable(),
  };
}

/**
 * 按 permissions 组装 ctx：没声明权限的能力不会出现在返回对象上（如 JsonFormatter 得到 {}）。
 * 注意：Renderer 自己的代码理论上仍可绕过 ctx 直调 window.electronAPI，
 * 所以真正的边界在 Main 侧（未注册通道 + sender 校验），这里负责正常用法下的最小权限。
 */
export function buildContext(permissions: readonly Permission[]): Partial<ToolContext> {
  const ctx: Partial<ToolContext> = {};
  if (permissions.includes("fs:read")) ctx.fs = makeFsApi();
  if (permissions.includes("sys:info")) ctx.system = makeSystemApi();
  if (permissions.includes("window:hide")) ctx.window = makeWindowApi();
  if (permissions.includes("git:proxy")) ctx.gitProxy = makeGitProxyApi();
  return ctx;
}