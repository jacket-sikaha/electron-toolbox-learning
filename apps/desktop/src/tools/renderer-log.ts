// 渲染进程日志统一入口：preload 转发到 Main 的 electron-log；未暴露时降级到 console（如单测）。
// 日志是全局基础设施，不进 ctx，也不需要 tool-manifest 权限。
interface ElectronLog {
  info: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
  error: (...args: unknown[]) => void;
  debug: (...args: unknown[]) => void;
}

function getLog(): ElectronLog {
  const api = (window as unknown as { electronAPI?: { log?: ElectronLog } }).electronAPI;
  return api?.log ?? console;
}

export const rendererLog: ElectronLog = {
  info: (...args) => getLog().info(...args),
  warn: (...args) => getLog().warn(...args),
  error: (...args) => getLog().error(...args),
  debug: (...args) => getLog().debug(...args),
};