// 工具组件映射表（仅 Renderer）：工具必须 lazy 加载，保证每个工具独立 chunk；
// 构建期由 scripts/check-code-split.mjs 守卫，运行时由 auditRegistry 校验 id 一致性。
import { lazy } from "react";
import type { ComponentType } from "react";
import type { ToolProps } from "./types";

// React.lazy 只认 default 导出，这里把各工具的具名导出包一层。
const JsonFormatter = lazy(() =>
  import("./JsonFormatter").then((m) => ({ default: m.JsonFormatter }))
);
const Base64Tool = lazy(() =>
  import("./Base64Tool").then((m) => ({ default: m.Base64Tool }))
);
const BigFileBase64Tool = lazy(() =>
  import("./BigFileBase64Tool").then((m) => ({ default: m.BigFileBase64Tool }))
);
const SystemInfoTool = lazy(() =>
  import("./SystemInfoTool").then((m) => ({ default: m.SystemInfoTool }))
);
const GitProxyTool = lazy(() =>
  import("./GitProxyTool").then((m) => ({ default: m.GitProxyTool }))
);

/** id → 组件；key 必须与 shared/tool-manifest.ts 的 meta.id 一致。 */
export const TOOL_COMPONENTS: Record<string, ComponentType<ToolProps>> = {
  "json-formatter": JsonFormatter,
  base64: Base64Tool,
  "big-base64": BigFileBase64Tool,
  "system-info": SystemInfoTool,
  "git-proxy": GitProxyTool,
};

/** 开发期自检：清单与组件映射双向一致，返回不一致项说明。 */
export function auditRegistry(manifestIds: readonly string[]): string[] {
  const problems: string[] = [];

  for (const id of manifestIds) {
    if (!TOOL_COMPONENTS[id]) {
      problems.push(`❌ 清单里声明了工具「${id}」,但 TOOL_COMPONENTS 里没有对应组件`);
    }
  }
  for (const id of Object.keys(TOOL_COMPONENTS)) {
    if (!manifestIds.includes(id)) {
      problems.push(`❌ TOOL_COMPONENTS 里有组件「${id}」,但清单里没有声明它`);
    }
  }

  return problems;
}