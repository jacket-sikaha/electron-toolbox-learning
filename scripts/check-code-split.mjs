// scripts/check-code-split.mjs —— 构建期守卫:工具是否真的被拆成了独立 chunk
//
// ════════════════════════════════════════════════════════════════════════
// 为什么需要这个脚本(而不是靠人记住)
// ════════════════════════════════════════════════════════════════════════//
// 懒加载最危险的失败模式是【漏配不报错】:
//   加第 5 个工具时,如果忘了写 lazy、直接静态 import 进来,
//   它会安安静静回到首包里 —— 编译通过、运行正常、没有任何提示。
//   唯一的症状是「首包莫名其妙变大了」,而这通常要几周后才被发现。
//
// 这与 Bug-008 / E-002 是同一条原则:
//   【允许配置错,但不允许配置错了不吭声】
//
// ────────────────────────────────────────────────────────────────────────
// 它检查什么
// ────────────────────────────────────────────────────────────────────────
//  1. 【硬失败】dist/assets 里的 JS chunk 数 ≥ 清单里的工具数 + 1
//     每个工具必须有自己的 chunk,否则说明它被打回首包了
//  2. 【硬失败】首包(index-*.js)不是唯一的大文件
//     只有一个 JS 文件 → 拆分根本没生效
//  3. 【软警告】首包体积超过 145 KB
//     这是一个「标定值」不是「真理」:阶段 7-2 实测首包约 141 KB,
//     react + react-dom 生产版就占 135.4 KB,所以 145 KB 已接近地板。
//     它变大就说明有新东西被静态塞进来了 —— 值得停下来看一眼。
//
// 用法:node scripts/check-code-split.mjs
// 已接进 package.json 的 build / build:electron / build:win,
// 所以「打包」和「检查」是同一个动作,不存在「忘了跑检查」。

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const DIST_ASSETS = join(ROOT, "dist", "assets");
const MANIFEST = join(ROOT, "shared", "tool-manifest.ts");

const MAIN_BUDGET_KB = 145;

function kb(bytes) {
  return Math.round((bytes / 1024) * 10) / 10;
}

function fail(lines) {
  console.error("\n❌ 代码拆分检查未通过\n");
  for (const line of lines) console.error("   " + line);
  console.error("");
  process.exit(1);
}

// ── 1. 收集产物 ────────────────────────────────────────────────────────
let files;
try {
  files = readdirSync(DIST_ASSETS);
} catch {
  fail([
    `找不到产物目录:${DIST_ASSETS}`,
    "先跑 vite build,再跑这个检查。",
  ]);
}

const jsChunks = files
  .filter((f) => f.endsWith(".js"))
  .map((f) => ({ name: f, bytes: statSync(join(DIST_ASSETS, f)).size }))
  .sort((a, b) => b.bytes - a.bytes);

if (jsChunks.length === 0) {
  fail(["dist/assets 里没有任何 .js 文件。", "构建没成功?"]);
}

// ── 2. 从清单里数出「应该有几个工具」 ─────────────────────────────────
// 这里用正则扫源码,不是 import —— 因为 manifest 是 .ts,Node 直接跑不了。
// 代价:如果哪天 manifest 的写法变了(比如 id 改成从变量生成),
// 这个正则就会数错。所以一旦数出来是 0,立刻报错而不是静默放过。
const manifestSrc = readFileSync(MANIFEST, "utf8");
const ids = [...manifestSrc.matchAll(/meta:\s*\{\s*id:\s*"([^"]+)"/g)].map(
  (m) => m[1]
);

if (ids.length === 0) {
  fail([
    "没能从 shared/tool-manifest.ts 里解析出任何工具 id。",
    "多半是清单写法变了,请同步修改 scripts/check-code-split.mjs 里的正则。",
  ]);
}

// ── 3. 硬检查 1:chunk 数够不够 ────────────────────────────────────────
const expected = ids.length + 1; // 工具各一个 chunk + 首包自身

if (jsChunks.length === 1) {
  fail([
    `产物里只有 1 个 JS 文件(${jsChunks[0].name}, ${kb(jsChunks[0].bytes)} KB)。`,
    "说明所有工具都还在首包里 —— 懒加载没有生效。",
    "检查 src/tools/index.ts:每个工具都应该是 lazy(() => import(...))。",
  ]);
}

if (jsChunks.length < expected) {
  fail([
    `期望至少 ${expected} 个 JS chunk(清单里 ${ids.length} 个工具 + 首包),`,
    `实际只有 ${jsChunks.length} 个:`,
    ...jsChunks.map((c) => `  · ${c.name}  ${kb(c.bytes)} KB`),
    "",
    "很可能有工具被静态 import 回了首包 —— 编译不会报错,只能靠这行检查抓。",
  ]);
}

// ── 4. 软警告:首包体积 ────────────────────────────────────────────────
const main = jsChunks[0];
const warnings = [];
if (kb(main.bytes) > MAIN_BUDGET_KB) {
  warnings.push(
    `首包 ${main.name} = ${kb(main.bytes)} KB,超过标定预算 ${MAIN_BUDGET_KB} KB。` +
      `  （react + react-dom 生产版约 135.4 KB,已接近地板）`
  );
}

// ── 5. 输出 ────────────────────────────────────────────────────────────
const toolChunks = jsChunks.slice(1);
console.log("\n✅ 代码拆分检查通过\n");
console.log(
  `   清单工具数 ${ids.length}  →  期望 chunk ≥ ${expected},实际 ${jsChunks.length}\n`
);
console.log("   首包  " + main.name.padEnd(34) + kb(main.bytes) + " KB");
for (const c of toolChunks) {
  console.log("   分包  " + c.name.padEnd(34) + kb(c.bytes) + " KB");
}
for (const w of warnings) console.warn("\n   ⚠ " + w);
console.log("");
