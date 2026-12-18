// JSON 格式化：纯 Renderer 逻辑，不需要任何 Node 能力，所以 permissions=[]、ctx={}。
import { useState, useMemo } from "react";
import type { ToolProps } from "./types";
import { ErrorBanner } from "./ui";

export function JsonFormatter(_props: ToolProps) {
  const [input, setInput] = useState("");
  const [indent, setIndent] = useState(2);

  const { output, error } = useMemo(() => {
    if (!input.trim()) {
      return { output: "", error: null };
    }
    try {
      const parsed = JSON.parse(input);
      return { output: JSON.stringify(parsed, null, indent), error: null };
    } catch (e) {
      return { output: "", error: (e as Error).message };
    }
  }, [input, indent]);

  return (
    <div className="tool">
      <header className="tool-header">
        <h2>JSON Formatter</h2>
        <label>
          缩进:
          <select value={indent} onChange={(e) => setIndent(Number(e.target.value))}>
            <option value={2}>2 空格</option>
            <option value={4}>4 空格</option>
            <option value={0}>压缩</option>
          </select>
        </label>
      </header>

      {error && <ErrorBanner error={error} bar={false} />}

      <div className="tool-body">
        <textarea
          className="input-area"
          placeholder="粘贴 JSON..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <pre className="output-area">{output}</pre>
      </div>
    </div>
  );
}