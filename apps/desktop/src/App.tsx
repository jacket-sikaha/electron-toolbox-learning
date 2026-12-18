// Renderer 根组件：注册表驱动。侧边栏来自 TOOL_MANIFEST，内容区按 activeTool 从
// TOOL_COMPONENTS 取懒加载组件，并按 manifest 的 permissions 裁剪出 ctx 注入。
import { useState, useMemo, Suspense } from "react";
import { TOOL_MANIFEST, getToolEntry } from "../shared/tool-manifest";
import { TOOL_COMPONENTS, auditRegistry } from "./tools";
import { ToolBoundary } from "./tools/ToolBoundary";
import { buildContext } from "./tools/context-factory";
import { rendererLog } from "./tools/renderer-log";

// 开发期自检：清单与组件映射必须一一对应。
{
  const problems = auditRegistry(TOOL_MANIFEST.map((t) => t.meta.id));
  if (problems.length > 0) {
    rendererLog.error("[registry audit]\n" + problems.join("\n"));
  }
}

export default function App() {
  const [activeTool, setActiveTool] = useState<string>("json-formatter");

  // 按当前工具权限裁剪 ctx；只在切换工具时重建，避免每次渲染产生新 props。
  const ctx = useMemo(() => {
    const entry = getToolEntry(activeTool);
    if (!entry) return {};
    return buildContext(entry.permissions);
  }, [activeTool]);

  const ActiveComponent = TOOL_COMPONENTS[activeTool];

  return (
    <div className="app">
      <aside className="sidebar">
        <h1>🧰 Toolbox</h1>
        <nav>
          {TOOL_MANIFEST.map((entry) => (
            <button
              key={entry.meta.id}
              className={activeTool === entry.meta.id ? "active" : ""}
              onClick={() => setActiveTool(entry.meta.id)}
            >
              <span className="sidebar-icon">{entry.meta.icon}</span>
              {entry.meta.name}
            </button>
          ))}
        </nav>
        <div className="sidebar-tip">
          💡 点「隐藏到托盘」后,
          <br />
          窗口会消失但应用仍在运行 ——
          <br />
          看系统托盘区找回它。
        </div>
      </aside>
      <main className="content">
        {ActiveComponent ? (
          // key 让切换工具时重建错误边界；fallback 刻意留空：本地 chunk 只有几毫秒，显示加载文案反而闪烁。
          <ToolBoundary key={activeTool} toolId={activeTool}>
            <Suspense fallback={<div className="tool-pending" aria-hidden />}>
              <ActiveComponent ctx={ctx} />
            </Suspense>
          </ToolBoundary>
        ) : (
          <div className="tool-missing">
            ⚠ 找不到工具组件:activeTool="{activeTool}"
            <br />
            <br />
            这说明 TOOL_MANIFEST 和 TOOL_COMPONENTS 不一致 ——
            打开控制台看 [registry audit] 的报错。
          </div>
        )}
      </main>
    </div>
  );
}