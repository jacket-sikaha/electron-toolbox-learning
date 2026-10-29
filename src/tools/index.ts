// src/tools/index.ts —— 组件映射表(只在 Renderer)
//
// ════════════════════════════════════════════════════════════════════════
// 阶段 5 核心文件 4/4:声明与实现分离的「实现」这一半
// 阶段 7-2:由「静态 import」改为「按需加载」
// ════════════════════════════════════════════════════════════════════════//
// 为什么这张表不能放进 shared/tool-manifest.ts?
//   因为它 import 的是 React 组件 —— Main 进程 import 组件会直接崩
//   (Node 里没有 document / window,构建也过不去)。
//   所以:【纯数据共享,React 实现留在 Renderer】。
//
// 这张表 + TOOL_MANIFEST 的分工:
//   TOOL_MANIFEST   :「有哪些工具、叫什么、要什么权限」← 两端都要读
//   TOOL_COMPONENTS :「id 对应的界面在哪」           ← 只有 Renderer 要读
//
// 加一个新工具,总共改两个文件:
//   ① shared/tool-manifest.ts  → 加一条声明(侧边栏自动出现)
//   ② src/tools/index.ts       → 加一行 lazy 映射(界面能被渲染出来)
//
// ────────────────────────────────────────────────────────────────────────
// 【阶段 7-2 的改造:静态 import → React.lazy】
//
// 这一改造的收益必须说清楚,否则日后会误读:
//
//   首包 152.5 KB 里,react + react-dom 生产版占 135.4 KB(88.8%),
//   4 个工具压缩后只有 8–12 KB。所以「把工具拆出去」最多只能移走
//   整包的 5%–8%,换算成耗时约 5–15 ms —— 而第 ② 段的测量抖动
//   本身就有 ±40 ms。**这笔收益在毫秒上是测不出来的。**
//
//   那为什么还要做?因为项目定位是「可无限扩展的工具箱」:
//   4 个工具时不值得,40 个工具时是必须。所以这次的定位是
//   【架构准备】,不是【性能优化】。验收指标也跟着换掉了:
//
//     ❌ 不能记成「启动变快」(噪声大于收益,无法验证)
//     ✅ 记成「首包字节数下降 + chunk 数 = 工具数 + 1」
//
//   这个指标零噪声,谁都能自己复现。守卫脚本:scripts/check-code-split.mjs
//
// ────────────────────────────────────────────────────────────────────────
// ⚠️ 懒加载最危险的失败模式:【漏配不报错】
//   你哪天加第 5 个工具,忘了写成 lazy、直接静态 import 进来,
//   它会安安静静回到首包里 —— 编译通过、运行正常、没有任何提示,
//   直到某天你发现首包莫名其妙又大了。
//   所以这个文件旁边配了一个构建期守卫(见 package.json 的 build 脚本),
//   它会在打包后检查「清单里每个工具是否都有自己的 chunk」。

import { lazy } from "react";
import type { ComponentType } from "react";
import type { ToolProps } from "./types";

/**
 * 把「具名导出」包装成 lazy 需要的「默认导出」。
 *
 * 为什么不能直接写 React.lazy(() => import("./JsonFormatter"))?
 *   因为 React.lazy 只认 default 导出,而我们的工具都是 export function Xxx
 *   (具名)。所以要多一步 .then(m => ({ default: m.Xxx }))。
 *
 * 另一种做法是给每个工具文件加一行 `export default`,但那会让
 * 「具名导出」和「默认导出」两种风格混在同一个目录里 —— 不值得,
 * 多写这半行 .then 更清楚。
 */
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

/**
 * id → 组件 的映射。
 *
 * key 必须与 shared/tool-manifest.ts 里的 meta.id 完全一致 ——
 * 不一致的后果是「侧边栏有这个工具,点了却渲染不出东西」。
 * 这类「字符串 key 对不上」的问题 TypeScript 帮不了你,
 * 所以下面 export 了一个自检函数,开发期可以跑一次。
 *
 * 注意:表结构一个字符都没变。阶段 5 留的那个「接口位」是真的接口位 ——
 * 换成 lazy 之后,App.tsx 的取用方式 TOOL_COMPONENTS[activeTool] 依然成立,
 * 只是外层要包一层 <Suspense>(见 App.tsx)。
 */
export const TOOL_COMPONENTS: Record<string, ComponentType<ToolProps>> = {
  "json-formatter": JsonFormatter,
  base64: Base64Tool,
  "big-base64": BigFileBase64Tool,
  "system-info": SystemInfoTool,
};

/**
 * 开发期自检:清单里的每个 id 都要有对应组件,反之亦然。
 *
 * 为什么需要它?因为「注册表」这种机制最典型的故障就是「登记了但没有实现」。
 * 把这类检查写成代码(而不是靠人记住),是注册表架构能不能长期维护的关键。
 *
 * 它检查的是「有没有」,不检查「是不是懒加载」—— 后者只能靠
 * 构建期的 chunk 检查(scripts/check-code-split.mjs),因为
 * 「这个组件最终被打进哪个 chunk」在运行时是看不见的。
 *
 * @returns 不一致项的说明;全部一致时返回空数组
 */
export function auditRegistry(
  manifestIds: readonly string[]
): string[] {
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
