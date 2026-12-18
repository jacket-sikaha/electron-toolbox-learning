// 下载清单的契约。与 scripts/make-manifest.mjs 一一对应。

export type Platform = "windows" | "macos";
export type Arch = "x64" | "arm64";

export interface DownloadAsset {
  platform: Platform;
  arch: Arch;
  kind: string;
  file: string;
  url: string;
  size: number;
  sha256: string;
}

export interface DownloadManifest {
  schema: number;
  version: string;
  tag: string;
  publishedAt: string;
  releaseUrl: string;
  assets: DownloadAsset[];
}

export const RELEASES_URL =
  "https://github.com/jacket-sikaha/electron-toolbox-learning/releases";

export async function loadManifest(): Promise<DownloadManifest | null> {
  try {
    const res = await fetch(
      `${import.meta.env.BASE_URL}download-manifest.json`,
      { cache: "no-store" }
    );
    if (!res.ok) throw new Error(`manifest ${res.status}`);
    return (await res.json()) as DownloadManifest;
  } catch {
    // 开发时没有 CI 产物,用一份示例清单把页面跑起来。
    // 生产构建里这个分支会被 tree-shake 掉。
    if (import.meta.env.DEV) {
      const { devManifest } = await import("./dev-manifest");
      return devManifest;
    }
    return null;
  }
}

export function findAsset(
  manifest: DownloadManifest | null,
  platform: Platform,
  arch: Arch
): DownloadAsset | null {
  if (!manifest) return null;
  return (
    manifest.assets.find((a) => a.platform === platform && a.arch === arch) ??
    null
  );
}

export function formatBytes(bytes: number): string {
  if (!bytes) return "—";
  const mb = bytes / 1024 / 1024;
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
}

export function formatDate(iso: string | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium" }).format(d);
}

export function shortSha(sha: string | undefined): string {
  if (!sha) return "—";
  return sha.slice(0, 12);
}
