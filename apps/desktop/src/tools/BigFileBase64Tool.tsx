// 大文件 Base64：Stream 分块读 + Worker 线程编码，进度订阅由 ctx.fs.bigBase64 收口。
// 局限：订阅随调用结束清理，但组件卸载时请求仍在飞，暂无取消句柄。
import { useEffect, useState } from "react";
import type { Base64Progress, BigBase64Result, ToolProps } from "./types";
import { formatBytes } from "./format";
import { rendererLog } from "./renderer-log";
import { ErrorBanner, ProgressBar, ToolFooter } from "./ui";

export function BigFileBase64Tool({ ctx }: ToolProps) {
  const [progress, setProgress] = useState<Base64Progress | null>(null);
  const [result, setResult] = useState<BigBase64Result | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);

  // 处理中显示已耗时。
  useEffect(() => {
    if (!loading) return;
    const start = Date.now();
    setElapsed(0);
    const timer = setInterval(() => {
      setElapsed(Date.now() - start);
    }, 100);
    return () => clearInterval(timer);
  }, [loading]);

  async function handleProcess() {
    setLoading(true);
    setError(null);
    setResult(null);
    setProgress(null);

    try {
      const res = await ctx.fs!.bigBase64((p) => setProgress(p));
      setResult(res);
    } catch (e) {
      rendererLog.error("BigFileBase64Tool: 大文件处理失败", e);
      setError((e as Error).message);
    } finally {
      setLoading(false);
      setProgress(null);
    }
  }

  const percent =
    progress && progress.total > 0
      ? Math.min(100, (progress.processed / progress.total) * 100)
      : 0;

  const expansionRatio =
    result && result.originalSize > 0
      ? (result.base64Size / result.originalSize).toFixed(3)
      : null;

  return (
    <div className="tool">
      <header className="tool-header">
        <h2>大文件 Base64(Stream + Worker)</h2>
        <button onClick={handleProcess} disabled={loading}>
          {loading ? `处理中... ${(elapsed / 1000).toFixed(1)}s` : "选择大文件"}
        </button>
      </header>

      {error && <ErrorBanner error={error} />}

      {loading && (
        <ProgressBar
          className="progress-panel"
          label="处理进度"
          detail={
            progress
              ? `${formatBytes(progress.processed)} / ${formatBytes(progress.total)}`
              : "初始化中..."
          }
          percent={percent}
          note={`${percent.toFixed(1)}% · Worker 线程编码中,界面保持可操作(试试拖动窗口)`}
        />
      )}

      {result && (
        <div className="result-stats">
          <span>📄 {result.name}</span>
          <span>原始:{formatBytes(result.originalSize)}</span>
          <span>Base64:{formatBytes(result.base64Size)}</span>
          <span className="result-ratio">
            膨胀率:×{expansionRatio}（理论值 1.333）
          </span>
          <span className="result-elapsed">耗时:{(elapsed / 1000).toFixed(2)}s</span>
        </div>
      )}

      <div className="tool-body">
        <pre className="output-area">
          {result?.base64
            ? result.base64.slice(0, 5000) +
              (result.base64.length > 5000
                ? `\n\n...（仅显示前 5000 字符,总长 ${result.base64.length}）`
                : "")
            : loading
              ? "处理中,请稍候..."
              : "点击「选择大文件」开始(可试 100MB+ 的文件)"}
        </pre>
      </div>

      <ToolFooter>
        <strong>这个工具用到的机制：</strong> Stream 分块读(内存 O(1) 不爆) + Worker Threads(CPU
        编码不占主线程) + ctx 收口的进度订阅(不再由组件自己管订阅/退订)。
        处理中试着拖动窗口、切换工具 —— 界面不卡就说明 Worker 生效了。
      </ToolFooter>
    </div>
  );
}