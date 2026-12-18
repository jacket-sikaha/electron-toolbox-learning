// 工具与框架之间的能力契约：ctx 是按 permissions 裁剪后的能力视图，由 Renderer 组装
// （方法无法跨 IPC 结构化克隆）；Main 侧负责实现能力并决定哪些通道被注册。
import type { Permission } from "../../shared/tool-manifest";
import type { GitProxyStatus } from "../../shared/git-proxy";

// 共享契约在这里再导出一次，方便工具组件只从 ./types 取类型
export type {
  GitProxyMode,
  GitProxySnapshot,
  GitProxyStatus,
  GitProxyWarning,
} from "../../shared/git-proxy";

/** 跨 IPC 传输后 Buffer 会变成 Uint8Array */
export interface FileContent {
  buffer: Uint8Array;
  name: string;
}

export interface SystemInfo {
  platform: string;
  arch: string;
  cpuModel: string;
  cpuCount: number;
  totalMem: number;
  freeMem: number;
  hostname: string;
  osVersion: string;
  electronVersion: string;
  chromeVersion: string;
  nodeVersion: string;
  appVersion: string;
  uptime: number;
}

export interface BigBase64Result {
  base64: string;
  name: string;
  originalSize: number;
  base64Size: number;
}

export interface Base64Progress {
  processed: number;
  total: number;
}

/** 框架能提供的全部能力，按能力分组（fs / system / window / gitProxy）。 */
export interface ToolContext {
  fs: {
    /** 选文件并读取（小文件，10MB 以内）。零入参 → Renderer 拿不到 path */
    selectAndReadFile(): Promise<FileContent | null>;
    /** 选大文件并用 Stream + Worker 转 Base64，绑定进度回调 */
    bigBase64(onProgress: (p: Base64Progress) => void): Promise<BigBase64Result | null>;
  };
  system: {
    getInfo(): Promise<SystemInfo>;
  };
  window: {
    /** 隐藏当前窗口到托盘 */
    hide(): Promise<void>;
  };
  /** git 全局代理：只暴露域操作（status / enable / disable），没有 run() 或任意命令。 */
  gitProxy: {
    status(): Promise<GitProxyStatus>;
    /** rawAddress 可以是 7890 / host:port / scheme://host:port */
    enable(rawAddress: string): Promise<GitProxyStatus>;
    disable(): Promise<GitProxyStatus>;
  };
}

/** 工具组件收到的 props */
export interface ToolProps {
  /** 按 permissions 裁剪后的能力视图；未声明的能力在类型和运行时都不存在。 */
  ctx: Partial<ToolContext>;
}

/** 权限 → 能力命名空间的映射表 */
export const CONTEXT_PERMISSION_MAP: Record<keyof ToolContext, Permission> = {
  fs: "fs:read",
  system: "sys:info",
  window: "window:hide",
  gitProxy: "git:proxy",
};