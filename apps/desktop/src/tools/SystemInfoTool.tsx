// 系统信息：只读能力（ctx.system.getInfo + ctx.window.hide），数据来自 Main 的 os/process API。
import { useEffect, useState } from "react";
import type { SystemInfo, ToolProps } from "./types";
import { formatMemory } from "./format";
import { rendererLog } from "./renderer-log";
import { ErrorBanner, ProgressBar } from "./ui";

// 把秒数格式化成「x 天 x 小时 x 分钟」
function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days} 天 ${hours} 小时`;
  if (hours > 0) return `${hours} 小时 ${minutes} 分钟`;
  return `${minutes} 分钟`;
}

type DebugApi = {
  electronAPI?: {
    debugCrash?: () => Promise<void>;
    debugUncaught?: () => Promise<void>;
  };
};

function debugApi() {
  return (window as unknown as DebugApi).electronAPI;
}

export function SystemInfoTool({ ctx }: ToolProps) {
  const [info, setInfo] = useState<SystemInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function loadInfo() {
    setLoading(true);
    setError(null);
    try {
      const data = await ctx.system!.getInfo();
      setInfo(data);
    } catch (e) {
      rendererLog.error("SystemInfoTool: 获取系统信息失败", e);
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  // 挂载时自动加载一次。
  useEffect(() => {
    void loadInfo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const usedMem = info ? info.totalMem - info.freeMem : 0;
  const memPercent = info ? (usedMem / info.totalMem) * 100 : 0;

  return (
    <div className="tool">
      <header className="tool-header">
        <h2>系统信息</h2>
        <div className="tool-actions">
          <button onClick={loadInfo} disabled={loading}>
            {loading ? "读取中..." : "刷新"}
          </button>
          <button
            onClick={() => ctx.window!.hide()}
            title="隐藏到系统托盘(从托盘图标可以唤回)"
          >
            隐藏到托盘
          </button>
        </div>
      </header>

      {error && <ErrorBanner error={error} />}

      <div className="info-body">
        {info && (
          <>
            <ProgressBar
              className="info-mem"
              label="内存占用"
              detail={
                <>
                  {formatMemory(usedMem)} / {formatMemory(info.totalMem)}(
                  {memPercent.toFixed(1)}%)
                </>
              }
              percent={memPercent}
              color={
                memPercent > 85 ? "#f48771" : memPercent > 65 ? "#dcdcaa" : "#4ec9b0"
              }
              transition="width 0.3s"
            />

            <table className="info-table">
              <tbody>
                {[
                  ["操作系统", `${info.platform} (${info.arch})`],
                  ["系统版本", info.osVersion],
                  ["主机名", info.hostname],
                  ["CPU", info.cpuModel],
                  ["CPU 核心数", `${info.cpuCount} 核`],
                  ["系统运行时长", formatUptime(info.uptime)],
                  ["—", ""],
                  ["Electron 版本", info.electronVersion],
                  ["Chromium 版本", info.chromeVersion],
                  ["Node.js 版本", info.nodeVersion],
                  ["应用版本", info.appVersion],
                ].map(([label, value]) =>
                  label === "—" ? (
                    <tr key={label} className="info-divider">
                      <td colSpan={2}>
                        <hr />
                      </td>
                    </tr>
                  ) : (
                    <tr key={label}>
                      <td className="info-label">{label}</td>
                      <td className="info-value">{value}</td>
                    </tr>
                  )
                )}
              </tbody>
            </table>

            <div className="info-note">
              <strong>为什么这些数据要走 IPC?</strong>
              <br />
              <code>os.cpus()</code> / <code>os.totalmem()</code> /{" "}
              <code>process.versions</code> 都是 Node API，Renderer 在 contextIsolation 下碰不到。
              <br />
              但它们<span className="info-highlight">只读、无入参、无副作用</span>
              ，是 IPC 里最安全的一类 —— 对比 Base64 工具的「读文件」，那个有副作用，
              所以需要文件大小限制和路径防御。
              <br />
              <br />
              本工具声明了 <code>["sys:info", "window:hide"]</code>，所以框架给它的 ctx 里有{" "}
              <code>system</code> 和 <code>window</code> 两个命名空间 —— 但也仅此而已。
            </div>
          </>
        )}
        {!info && !loading && !error && (
          <div className="info-empty">暂无数据,点击「刷新」重试</div>
        )}
      </div>

      {/* crashReporter 调试面板（临时） */}
      <div className="debug-panel">
        <strong>⚠ 调试:crashReporter 测试</strong>
        <br />
        <span>这两个按钮触发主进程崩溃/未捕获异常,验证 crashReporter 是否正常工作。</span>
        <br />
        <span>崩溃后应用会退出 —— 重启后查看日志文件确认崩溃报告已记录。</span>
        <div className="debug-actions">
          <button className="debug-btn" onClick={() => void debugApi()?.debugCrash?.()}>
            触发 crash
          </button>
          <button className="debug-btn" onClick={() => void debugApi()?.debugUncaught?.()}>
            触发 uncaught
          </button>
        </div>
      </div>
    </div>
  );
}