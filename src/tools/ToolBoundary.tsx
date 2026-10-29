// src/tools/ToolBoundary.tsx —— 工具组件的错误边界
//
// ════════════════════════════════════════════════════════════════════════
// 阶段 7-2 引入:为什么「按需加载」必须配一个错误边界
// ════════════════════════════════════════════════════════════════════════//
// React.lazy 的加载是一个【会失败的异步操作】:
//   - 打包后某个 chunk 文件缺失(半卸载、更新装到一半、磁盘错误)
//   - 自定义协议/路径配置写错,chunk 请求 404
//   - 磁盘读到一半 IO 错误
//
// 这些失败会以 Promise reject 的形式冒出来,而 React 的处理方式是:
// 交给【最近的错误边界】。没有边界 → 整个 React 树卸载 → 白屏。
// 也就是说:懒加载把一个「静态 import 时根本不存在」的运行时失败点
// 引了进来。所以边界不是可选项,是这个改造的配套零件。
//
// 为什么不把边界放在 <App> 最外层?
//   放在外层,一个工具崩了整页都会变成错误页,侧边栏也没了 ——
//   用户没法切到别的工具自救。放在内容区、并以 toolId 作 key
//   (见 App.tsx),就能做到「坏一个工具,其余照用」,而且切走再切回
//   会自动重置错误状态、重新尝试加载。

import { Component } from "react";
import type { ErrorInfo, ReactNode } from "react";
import { rendererLog } from "./renderer-log";

interface Props {
  /** 出错时告诉用户是哪个工具坏了 */
  toolId: string;
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class ToolBoundary extends Component<Props, State> {
  state: State = { error: null };

  /**
   * 必须是 static。
   * React 在渲染过程中用它在类实例之外定位边界 —— 写成实例方法不会被调用。
   * 返回 null 表示「已处理,不要再往上抛」;返回 state 表示「继续上抛」。
   */
  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  /** componentDidCatch 用来做【副作用】(记日志),不负责改 UI */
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
      <div style={{ padding: "32px", color: "#f48771", lineHeight: 1.8 }}>
        <div style={{ fontSize: "15px", marginBottom: "12px" }}>
          ⚠ 工具「{this.props.toolId}」加载失败
        </div>
        <div style={{ color: "#858585", fontSize: "13px" }}>
          这通常是 <code>chunk</code> 文件没读到(安装不完整 / 磁盘错误)。
          <br />
          侧边栏其它工具不受影响,可以切走再切回来重试。
        </div>
        <pre
          style={{
            marginTop: "16px",
            padding: "12px",
            background: "#1e1e1e",
            border: "1px solid #3c3c3c",
            borderRadius: "4px",
            fontSize: "12px",
            whiteSpace: "pre-wrap",
          }}
        >
          {error.message}
        </pre>
        <button
          onClick={() => this.setState({ error: null })}
          style={{ marginTop: "16px" }}
        >
          重试
        </button>
      </div>
    );
  }
}
