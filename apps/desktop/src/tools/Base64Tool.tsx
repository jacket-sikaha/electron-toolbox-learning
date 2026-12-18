// Base64 工具：经 ctx.fs 选文件并读取，Renderer 内用 FileReader 转 Base64。
import { useState } from "react";
import type { ToolProps } from "./types";
import { rendererLog } from "./renderer-log";
import { ErrorBanner, ToolFooter } from "./ui";

export function Base64Tool({ ctx }: ToolProps) {
  const [base64, setBase64] = useState("");
  const [fileName, setFileName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSelectFile() {
    setLoading(true);
    setError(null);
    setBase64("");
    setFileName("");

    try {
      const result = await ctx.fs!.selectAndReadFile();

      if (!result) {
        // 用户取消选择
        setLoading(false);
        return;
      }

      setFileName(result.name);

      // TS 5.7 起裸 Uint8Array 含 SharedArrayBuffer，而 IPC 结构化克隆保证普通 ArrayBuffer，
      // 这里收窄类型即可，避免 new Uint8Array(buffer) 多复制一整份文件。
      const blob = new Blob([result.buffer as Uint8Array<ArrayBuffer>]);
      const reader = new FileReader();

      reader.onload = () => {
        // dataURL 形如 data:application/octet-stream;base64,XXXX，只取逗号后的内容。
        const dataUrl = reader.result as string;
        const base64Content = dataUrl.split(",")[1] || "";
        setBase64(base64Content);
        setLoading(false);
      };

      reader.onerror = () => {
        rendererLog.error("Base64Tool: FileReader 读取失败");
        setError("文件读取失败(FileReader 错误)");
        setLoading(false);
      };

      reader.readAsDataURL(blob);
    } catch (e) {
      rendererLog.error("Base64Tool: 选文件失败", e);
      setError((e as Error).message);
      setLoading(false);
    }
  }

  return (
    <div className="tool">
      <header className="tool-header">
        <h2>Base64 工具</h2>
        <button onClick={handleSelectFile} disabled={loading}>
          {loading ? "读取中..." : "选择文件"}
        </button>
      </header>

      {error && <ErrorBanner error={error} />}

      {fileName && (
        <div className="tool-strip">
          📄 {fileName} ({(base64.length / 1024).toFixed(1)}KB Base64)
        </div>
      )}

      <div className="tool-body">
        <pre className="output-area">
          {base64 || (loading ? "等待选择文件..." : "点击「选择文件」开始")}
        </pre>
      </div>

      <ToolFooter>
        <strong>权限链：</strong> manifest 里声明 <code>permissions: ["fs:read"]</code> → 框架调用
        buildContext 组装出 <code>ctx.fs</code> → 本组件调 <code>ctx.fs.selectAndReadFile()</code>。
        全程没有出现过 ipcRenderer。
      </ToolFooter>
    </div>
  );
}