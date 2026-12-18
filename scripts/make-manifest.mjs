// scripts/make-manifest.mjs —— 从 electron-builder 产物生成下载清单
//
// 为什么在 CI 里生成,而不是让网页运行时调 GitHub API:
//   · 匿名 API 有 60 次/小时的限流,共享出口 IP 很容易打满
//   · Releases 资产的下载重定向对跨域 fetch 不总是友好
//   · 清单随站点一起发布 = 同源读取,零网络不确定性
//
// 用法:
//   node scripts/make-manifest.mjs \
//     --dir artifacts --version 0.3.0 --tag v0.3.0 \
//     --repo jacket-sikaha/electron-toolbox-learning \
//     --out artifacts/download-manifest.json

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith("--")) continue;
    args[key.slice(2)] = argv[i + 1];
    i += 1;
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const dir = args.dir;
const version = args.version;
const tag = args.tag ?? `v${version}`;
const repo = args.repo;
const out = args.out ?? join(dir ?? ".", "download-manifest.json");

if (!dir || !version || !repo) {
  console.error(
    "缺少参数。需要 --dir <产物目录> --version <x.y.z> --repo <owner/name>"
  );
  process.exit(1);
}

/** 与 electron-builder.yml 的 artifactName 一一对应。改那里就要改这里。 */
const PATTERNS = [
  {
    re: /-win-(x64|arm64)-setup\.exe$/i,
    platform: "windows",
    kind: "installer",
  },
  {
    re: /-mac-(arm64|x64)\.dmg$/i,
    platform: "macos",
    kind: "dmg",
  },
];

function sha256(path) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    createReadStream(path)
      .on("data", (chunk) => hash.update(chunk))
      .on("end", () => resolve(hash.digest("hex")))
      .on("error", reject);
  });
}

async function main() {
  const entries = await readdir(dir, { withFileTypes: true });
  const assets = [];

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const match = PATTERNS.map((p) => ({ ...p, m: p.re.exec(entry.name) }))
      .find((p) => p.m);
    if (!match) continue;

    const full = join(dir, entry.name);
    const info = await stat(full);
    const digest = await sha256(full);

    assets.push({
      platform: match.platform,
      arch: match.m[1],
      kind: match.kind,
      file: entry.name,
      url: `https://github.com/${repo}/releases/download/${tag}/${entry.name}`,
      size: info.size,
      sha256: digest,
    });
    console.log(`  + ${match.platform}/${match.m[1]}  ${entry.name}`);
  }

  // 固定顺序:windows → mac arm64 → mac x64,页面不用再排
  const order = { "windows:x64": 0, "macos:arm64": 1, "macos:x64": 2 };
  assets.sort(
    (a, b) =>
      (order[`${a.platform}:${a.arch}`] ?? 99) -
      (order[`${b.platform}:${b.arch}`] ?? 99)
  );

  if (assets.length === 0) {
    console.error(`在 ${dir} 里没找到匹配的安装包。检查 artifactName 规则。`);
    process.exit(1);
  }

  const manifest = {
    schema: 1,
    version,
    tag,
    publishedAt: new Date().toISOString(),
    releaseUrl: `https://github.com/${repo}/releases/tag/${tag}`,
    assets,
  };

  await writeFile(out, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  console.log(`\n已写入 ${out}(${assets.length} 个资产)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
