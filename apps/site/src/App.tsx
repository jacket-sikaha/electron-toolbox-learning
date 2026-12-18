import { useEffect, useMemo, useState } from "react";
import iconUrl from "./assets/icon.png";
import shotHero from "./assets/shots/hero.png";
import {
  RELEASES_URL,
  findAsset,
  formatBytes,
  formatDate,
  loadManifest,
  shortSha,
  type Arch,
  type DownloadAsset,
  type DownloadManifest,
  type Platform,
} from "./lib/manifest";

function detectOs(): "windows" | "macos" | "unknown" {
  const ua = navigator.userAgent;
  if (/Windows/i.test(ua)) return "windows";
  if (/Macintosh|Mac OS X/i.test(ua)) return "macos";
  return "unknown";
}

function DownloadLink({
  asset,
  label,
  variant = "secondary",
}: {
  asset: DownloadAsset | null;
  label: string;
  variant?: "primary" | "secondary";
}) {
  const base =
    "inline-flex items-center justify-center gap-2 rounded-sm px-5 py-3 text-sm font-semibold transition-colors";
  const style =
    variant === "primary"
      ? "bg-lamp text-[#1b1408] hover:bg-[#e6ad5e]"
      : "border border-rule text-ink hover:border-faint";

  if (!asset) {
    return (
      <a
        href={RELEASES_URL}
        className={`${base} ${style}`}
        target="_blank"
        rel="noreferrer"
      >
        {label}
      </a>
    );
  }

  return (
    <a href={asset.url} className={`${base} ${style}`} download>
      <span aria-hidden="true">↓</span>
      {label}
      <span className="font-mono text-[11px] font-normal opacity-70">
        {formatBytes(asset.size)}
      </span>
    </a>
  );
}

function CopySha({ sha }: { sha: string | undefined }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    if (!sha) return;
    try {
      await navigator.clipboard.writeText(sha);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* 剪贴板不可用时静默:用户仍能手动选中 */
    }
  }

  return (
    <button
      type="button"
      onClick={copy}
      className="font-mono text-[10px] text-faint transition-colors hover:text-muted"
      title={sha ?? "暂无校验值"}
    >
      {copied ? "已复制" : `sha256 ${shortSha(sha)}`}
    </button>
  );
}

function AssetRow({
  title,
  archLabel,
  asset,
}: {
  title: string;
  archLabel: string;
  asset: DownloadAsset | null;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-sm border border-rule bg-surface p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        <span className="font-mono text-[10px] tracking-[0.14em] text-faint">
          {archLabel}
        </span>
      </div>

      {asset ? (
        <>
          <p className="break-all font-mono text-[12px] leading-relaxed text-body">
            {asset.file}
          </p>
          <div className="flex items-center justify-between gap-3 border-t border-rule pt-3">
            <span className="font-mono text-[11px] text-muted">
              {formatBytes(asset.size)}
            </span>
            <CopySha sha={asset.sha256} />
          </div>
          <a
            href={asset.url}
            download
            className="mt-1 inline-flex items-center justify-center rounded-sm border border-rule px-4 py-2 text-xs font-semibold text-ink transition-colors hover:border-lamp hover:text-lamp"
          >
            下载 {title}
          </a>
        </>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-xs leading-relaxed text-muted">
            这次发布还没有这个平台的构建。
          </p>
          <a
            href={RELEASES_URL}
            target="_blank"
            rel="noreferrer"
            className="text-xs text-lamp underline underline-offset-4"
          >
            去 Releases 查看全部资产
          </a>
        </div>
      )}
    </div>
  );
}

function WindowFrame({ src, alt }: { src: string; alt: string }) {
  return (
    <div className="overflow-hidden rounded-md border border-rule bg-surface shadow-[0_30px_80px_-40px_rgba(0,0,0,0.9)]">
      <div className="flex items-center gap-2 border-b border-rule px-3 py-2">
        <span className="flex gap-1.5" aria-hidden="true">
          <i className="h-2 w-2 rounded-full bg-[#3a3936]" />
          <i className="h-2 w-2 rounded-full bg-[#3a3936]" />
          <i className="h-2 w-2 rounded-full bg-[#3a3936]" />
        </span>
        <span className="truncate font-mono text-[10px] text-faint">
          ElectronToolbox
        </span>
      </div>
      <img
        src={src}
        alt={alt}
        className="block w-full"
      />
    </div>
  );
}

export default function App() {
  const [manifest, setManifest] = useState<DownloadManifest | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    void loadManifest().then((m) => {
      if (!alive) return;
      setManifest(m);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const os = useMemo(detectOs, []);
  const win = findAsset(manifest, "windows", "x64");
  const macArm = findAsset(manifest, "macos", "arm64");
  const macX64 = findAsset(manifest, "macos", "x64");

  const version = manifest?.version;
  const date = formatDate(manifest?.publishedAt);
  const isMac = os === "macos";

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-rule bg-page/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1180px] items-center justify-between px-6">
          <a href="#top" className="flex items-center gap-2.5">
            <img src={iconUrl} alt="" className="h-7 w-7 rounded-[6px]" />
            <span className="text-sm font-semibold tracking-tight text-ink">
              ElectronToolbox
            </span>
          </a>
          <nav className="flex items-center gap-6 text-xs text-muted">
            <a href="#download" className="hidden hover:text-ink sm:inline">
              下载
            </a>
            <a href="#tools" className="hidden hover:text-ink sm:inline">
              工具
            </a>
            <a href="#install" className="hidden hover:text-ink sm:inline">
              安装
            </a>
            <a
              href="https://github.com/jacket-sikaha/electron-toolbox-learning"
              target="_blank"
              rel="noreferrer"
              className="hover:text-ink"
            >
              GitHub ↗
            </a>
          </nav>
        </div>
      </header>

      <main id="top">
        {/* ── Hero ─────────────────────────────────────────────── */}
        <section className="mx-auto max-w-[1180px] px-6 pb-20 pt-16 sm:pt-24">
          <div className="grid items-center gap-14 lg:grid-cols-[1.02fr_1.28fr]">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-faint">
                Windows · macOS — v{version ?? "0.3.0"}
              </p>
              <h1 className="mt-5 text-4xl font-semibold leading-[1.08] tracking-tight text-ink sm:text-5xl">
                一个常驻托盘的
                <br />
                本地工具箱
              </h1>
              <p className="mt-5 max-w-[46ch] text-[15px] leading-relaxed text-body">
                JSON 格式化、Base64、大文件编码、系统信息、git 代理。
                处理都在本机完成；关掉窗口不会退出，托盘随时唤回。
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                {isMac ? (
                  <>
                    <DownloadLink
                      asset={macArm}
                      label="下载 macOS（Apple Silicon）"
                      variant="primary"
                    />
                    <DownloadLink asset={macX64} label="Intel 版" />
                  </>
                ) : (
                  <>
                    <DownloadLink
                      asset={win}
                      label="下载 Windows 版"
                      variant="primary"
                    />
                    <DownloadLink asset={macArm} label="macOS（Apple Silicon）" />
                  </>
                )}
              </div>

              <p className="mt-5 font-mono text-[11px] text-faint">
                v{version ?? "0.3.0"} · {date} ·{" "}
                {manifest ? "Windows 10+ / macOS 12+" : "暂无发布清单"}
              </p>
            </div>

            <WindowFrame
              src={shotHero}
              alt="Git 代理工具界面：路由示意图与配置文件预览"
            />
          </div>
        </section>

        {/* ── 下载 ─────────────────────────────────────────────── */}
        <section
          id="download"
          className="border-t border-rule bg-[#111110] py-16"
        >
          <div className="mx-auto max-w-[1180px] px-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-faint">
                  Download
                </p>
                <h2 className="mt-3 text-2xl font-semibold tracking-tight text-ink">
                  选择你的平台
                </h2>
              </div>
              <a
                href={manifest?.releaseUrl ?? RELEASES_URL}
                target="_blank"
                rel="noreferrer"
                className="font-mono text-[11px] text-muted underline underline-offset-4 hover:text-ink"
              >
                全部版本与校验值 ↗
              </a>
            </div>

            <div className="mt-8 grid gap-4 md:grid-cols-2">
              <div className="flex flex-col gap-3">
                <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-faint">
                  Windows
                </p>
                <AssetRow title="Windows 安装包" archLabel="X64" asset={win} />
              </div>
              <div className="flex flex-col gap-3">
                <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-faint">
                  macOS
                </p>
                <AssetRow
                  title="Apple Silicon"
                  archLabel="ARM64"
                  asset={macArm}
                />
                <AssetRow title="Intel" archLabel="X64" asset={macX64} />
              </div>
            </div>

            {loaded && !manifest && (
              <p className="mt-6 text-xs leading-relaxed text-muted">
                暂时没有读取到发布清单。所有安装包仍在{" "}
                <a
                  href={RELEASES_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="text-lamp underline underline-offset-4"
                >
                  GitHub Releases
                </a>
                。
              </p>
            )}
          </div>
        </section>

        {/* ── 工具清单 ─────────────────────────────────────────── */}
        <section id="tools" className="mx-auto max-w-[1180px] px-6 py-16">
          <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-faint">
            Tools
          </p>
          <h2 className="mt-3 text-2xl font-semibold tracking-tight text-ink">
            五个工具，一个窗口
          </h2>
          <p className="mt-3 max-w-[52ch] text-sm leading-relaxed text-muted">
            每个工具只做一件事，彼此不感知。加新工具不需要改外壳——
            侧边栏和权限都从同一份清单生成。
          </p>

          <div className="mt-8 grid gap-px overflow-hidden rounded-sm border border-rule bg-rule md:grid-cols-3">
            {[
              {
                name: "JSON 格式化",
                tag: "JSON",
                body: "格式化、压缩、调整缩进。解析在本地完成，长文本也不会卡住输入。",
              },
              {
                name: "Base64",
                tag: "BASE64",
                body: "文本与文件互转，显示编码后的体积膨胀率，方便核对。",
              },
              {
                name: "大文件 Base64",
                tag: "STREAM",
                body: "Stream 分块读、Worker 编码，主线程不阻塞，进度分块回传。",
              },
              {
                name: "系统信息",
                tag: "SYSINFO",
                body: "CPU、内存、运行时版本一次看全。只读、无入参，是最安全的一类能力。",
              },
              {
                name: "Git 代理",
                tag: "GIT",
                body: "切换全局 http.proxy，写入前先展示 diff；关闭时恢复接管前的值。",
              },
              {
                name: "下一个工具",
                tag: "SLOT",
                body: "一个组件加一条清单声明就够了。工具之间共享的是契约，不是代码。",
              },
            ].map((tool) => (
              <div key={tool.tag} className="bg-surface p-5">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="text-sm font-semibold text-ink">
                    {tool.name}
                  </h3>
                  <span className="font-mono text-[9px] tracking-[0.16em] text-faint">
                    {tool.tag}
                  </span>
                </div>
                <p className="mt-2 text-[13px] leading-relaxed text-muted">
                  {tool.body}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* ── 能力 ─────────────────────────────────────────────── */}
        <section className="border-y border-rule bg-[#111110] py-16">
          <div className="mx-auto grid max-w-[1180px] gap-10 px-6 md:grid-cols-3">
            {[
              {
                tag: "LOCAL",
                title: "不联网也能用",
                body: "文件、配置、剪贴板内容只在本机流转。除了检查更新，应用不需要网络。",
              },
              {
                tag: "REGISTRY",
                title: "加工具不用改壳",
                body: "一个组件加一条清单声明，侧边栏和权限自动出现。工具之间互不感知。",
              },
              {
                tag: "TRAY",
                title: "常驻，但不打扰",
                body: "关闭窗口只是隐藏。托盘菜单负责显示、更新与退出，Windows 支持自动更新。",
              },
            ].map((item) => (
              <div key={item.tag}>
                <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-lamp">
                  {item.tag}
                </p>
                <h3 className="mt-3 text-base font-semibold text-ink">
                  {item.title}
                </h3>
                <p className="mt-2 text-[13px] leading-relaxed text-muted">
                  {item.body}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* ── 安装说明 ─────────────────────────────────────────── */}
        <section id="install" className="mx-auto max-w-[1180px] px-6 py-16">
          <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-faint">
            Install
          </p>
          <h2 className="mt-3 text-2xl font-semibold tracking-tight text-ink">
            安装前先看这两段
          </h2>

          <div className="mt-8 grid gap-4 md:grid-cols-2">
            <div className="rounded-sm border border-rule bg-surface p-5">
              <div className="flex items-baseline justify-between">
                <h3 className="text-sm font-semibold text-ink">Windows</h3>
                <span className="font-mono text-[10px] text-faint">NSIS</span>
              </div>
              <ol className="mt-4 space-y-3 text-[13px] leading-relaxed text-body">
                <li className="flex gap-3">
                  <span className="font-mono text-[11px] text-lamp">01</span>
                  运行 `.exe`，若出现 SmartScreen，点「更多信息 → 仍要运行」。
                </li>
                <li className="flex gap-3">
                  <span className="font-mono text-[11px] text-lamp">02</span>
                  安装器支持选择目录，并创建桌面与开始菜单快捷方式。
                </li>
                <li className="flex gap-3">
                  <span className="font-mono text-[11px] text-lamp">03</span>
                  安装后可从托盘菜单检查更新；新版本会自动下载。
                </li>
              </ol>
            </div>

            <div className="rounded-sm border border-rule bg-surface p-5">
              <div className="flex items-baseline justify-between">
                <h3 className="text-sm font-semibold text-ink">macOS</h3>
                <span className="font-mono text-[10px] text-clay">未签名</span>
              </div>
              <ol className="mt-4 space-y-3 text-[13px] leading-relaxed text-body">
                <li className="flex gap-3">
                  <span className="font-mono text-[11px] text-lamp">01</span>
                  打开 `.dmg`，把应用拖进「应用程序」。
                </li>
                <li className="flex gap-3">
                  <span className="font-mono text-[11px] text-lamp">02</span>
                  首次启动若被拦截，去「系统设置 → 隐私与安全性」点「仍要打开」。
                </li>
                <li className="flex gap-3">
                  <span className="font-mono text-[11px] text-clay">!</span>
                  未签名版本暂不支持自动更新；应用内「检查更新」会打开本页。
                </li>
              </ol>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-rule py-8">
        <div className="mx-auto flex max-w-[1180px] flex-wrap items-center justify-between gap-4 px-6">
          <p className="font-mono text-[10px] text-faint">
            ElectronToolbox · v{version ?? "0.3.0"}
          </p>
          <div className="flex items-center gap-5 text-[11px] text-muted">
            <a
              href="https://github.com/jacket-sikaha/electron-toolbox-learning"
              target="_blank"
              rel="noreferrer"
              className="hover:text-ink"
            >
              源码
            </a>
            <a
              href={RELEASES_URL}
              target="_blank"
              rel="noreferrer"
              className="hover:text-ink"
            >
              Releases
            </a>
            <a href="#top" className="hover:text-ink">
              回到顶部
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
