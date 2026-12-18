// 仅本地开发使用:production 构建不会包含它。
// 真实清单由 CI 的 scripts/make-manifest.mjs 生成。

import type { DownloadManifest } from "./manifest";

const base =
  "https://github.com/jacket-sikaha/electron-toolbox-learning/releases/download/v0.3.0";

export const devManifest: DownloadManifest = {
  schema: 1,
  version: "0.3.0",
  tag: "v0.3.0",
  publishedAt: new Date().toISOString(),
  releaseUrl:
    "https://github.com/jacket-sikaha/electron-toolbox-learning/releases/tag/v0.3.0",
  assets: [
    {
      platform: "windows",
      arch: "x64",
      kind: "installer",
      file: "ElectronToolbox-0.3.0-win-x64-setup.exe",
      url: `${base}/ElectronToolbox-0.3.0-win-x64-setup.exe`,
      size: 82_000_000,
      sha256: "0000000000000000000000000000000000000000000000000000000000000000",
    },
    {
      platform: "macos",
      arch: "arm64",
      kind: "dmg",
      file: "ElectronToolbox-0.3.0-mac-arm64.dmg",
      url: `${base}/ElectronToolbox-0.3.0-mac-arm64.dmg`,
      size: 94_000_000,
      sha256: "0000000000000000000000000000000000000000000000000000000000000000",
    },
    {
      platform: "macos",
      arch: "x64",
      kind: "dmg",
      file: "ElectronToolbox-0.3.0-mac-x64.dmg",
      url: `${base}/ElectronToolbox-0.3.0-mac-x64.dmg`,
      size: 96_000_000,
      sha256: "0000000000000000000000000000000000000000000000000000000000000000",
    },
  ],
};
