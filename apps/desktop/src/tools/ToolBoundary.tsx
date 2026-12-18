// 工具级错误边界：React.lazy 的 chunk 加载失败会以 Promise reject 冒泡，没有边界会白屏。
// 放在内容区并以 toolId 为 key（见 App.tsx），坏一个工具不影响侧边栏和其它工具。
import { Component } from "react";
import type { ErrorInfo, ReactNode } from "react";
import { rendererLog } from "./renderer-log";

interface Props {
  toolId: string;
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class ToolBoundary extends Component<Props, State> {
  state: State = { error: null };

  /** 必须为 static：React 在实例之外调用它来把异常转成 state。 */
  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  /** 只做副作用（记日志），不改 UI。 */
  componentDidCatch(error: Error, info: ErrorInfo) {
    rendererLog.error(
      `[tool-boundary] 工具「${this.props.toolId}」渲染失败:\n` +
        `${error.message}\n组件栈:\n${info.componentStack ?? "(无)"}`
    );
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="tool-crash">
        <div className="tool-crash-title">⚠ 工具「{this.props.toolId}」加载失败</div>
        <div className="tool-crash-hint">
          这通常是 <code>chunk</code> 文件没读到(安装不完整 / 磁盘错误)。
          <br />
          侧边栏其它工具不受影响,可以切走再切回来重试。
        </div>
        <pre>{error.message}</pre>
        <button onClick={() => this.setState({ error: null })}>重试</button>
      </div>
    );
  }
}