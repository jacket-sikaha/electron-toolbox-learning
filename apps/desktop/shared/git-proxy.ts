// shared/git-proxy.ts —— git 代理工具的「共享契约」
//
// 这个文件被三方同时加载:
//   Main      → 用 normalizeProxyAddress() 校验入参、用 GitProxyStatus 产出结果
//   Preload   → 用 GitProxyStatus 标注桥的返回类型
//   Renderer  → 用 normalizeProxyAddress() 做输入框的实时预览
//
// ────────────────────────────────────────────────────────────────────────
// 为什么地址归一化要放在 shared,而不是各写一份?
//
// 如果 Renderer 预览说「会写入 http://127.0.0.1:7890」,
// 而 Main 实际写入的是别的东西,用户看到的和实际发生的就是两回事 ——
// 这是最难排查的一类 Bug:界面没报错,配置却不对。
//
// 把这条规则放进一个【纯函数】共享:两边调同一个函数,结论不可能分叉。
// 这也解释了为什么这个文件里绝对不能 import electron / React ——
// 它必须能在任意一侧被执行。
// ────────────────────────────────────────────────────────────────────────

/** 归一化结果。失败时带一句能直接展示给用户的原因。 */
export type NormalizeProxyResult =
  | { ok: true; value: string }
  | { ok: false; reason: string };

/** git 里一个配置键的三种真实形态(不是「有没有值」这么简单) */
export type GitProxyValueState = "unset" | "empty" | "value";

/** 某个键的一份快照。values 用数组,因为 git 允许同一个键出现多次。 */
export interface GitProxySnapshot {
  state: GitProxyValueState;
  values: string[];
}

/**
 * 界面上呈现的四种状态。
 *
 * 注意它们不是「本工具开/关」两态 —— 真实世界有四种:
 *   direct    没有 http.proxy,git 直连
 *   proxy     当前值就是本工具写入的值
 *   restored  当前值是「接管前就存在」的值(比如公司代理)
 *   unmanaged 当前值和本工具记录的任何值都对不上(被外部改过)
 */
export type GitProxyMode = "direct" | "proxy" | "restored" | "unmanaged";

/**
 * 需要提醒用户的事实。
 *
 * 这里只返回「代号」,文案由 Renderer 决定 ——
 * Main 不该知道界面怎么说话,它只负责陈述事实。
 */
export type GitProxyWarning =
  | "legacy-https-proxy" // 存在 https.proxy,但 git 不读它
  | "proxy-removed-externally" // 我们写入的值被外部清掉了
  | "changed-externally" // 配置在接管之外被改动过
  | "state-recovered"; // 状态文件损坏,已备份

export interface GitProxyStatus {
  mode: GitProxyMode;
  /** 当前全局 http.proxy 的真实值 */
  effective: GitProxySnapshot;
  /** 第一次接管前记录的原值;从未接管过则为 null */
  original: GitProxySnapshot | null;
  /** 上一次成功写入的代理地址 */
  last: string | null;
  /** 历史遗留的 https.proxy(只用于提示,不参与任何写入) */
  legacy: GitProxySnapshot;
  warnings: GitProxyWarning[];
  /** 便于排错,也便于学习者知道 git 到底在哪 */
  gitVersion: string | null;
  /** 状态文件的绝对路径,显示给用户,避免「不知道它把东西存哪了」 */
  statePath: string;
}

const MIN_PORT = 1;
const MAX_PORT = 65535;
const MAX_LENGTH = 512;
const ALLOWED_SCHEMES = new Set(["http", "https", "socks4", "socks5", "socks5h"]);

function parsePort(raw: string): number | null {
  const port = Number(raw);
  if (!Number.isInteger(port)) return null;
  if (port < MIN_PORT || port > MAX_PORT) return null;
  return port;
}

/**
 * 把用户输入收敛成 git 认识的代理地址。
 *
 * 接受三种写法,其余一律拒绝(而不是猜):
 *   7890                    → http://127.0.0.1:7890
 *   127.0.0.1:7890          → http://127.0.0.1:7890
 *   socks5h://127.0.0.1:7891→ 原样保留(去掉结尾斜杠)
 *
 * 为什么只允许这几种协议?因为 http.proxy 的值会被 git/curl 解析,
 * 放开任意 scheme 等于把一个任意字符串塞进网络栈 —— 没有收益,只有风险。
 */
export function normalizeProxyAddress(input: unknown): NormalizeProxyResult {
  if (typeof input !== "string") {
    return { ok: false, reason: "输入必须是字符串" };
  }

  const raw = input.trim();
  if (!raw) return { ok: false, reason: "代理地址为空" };
  if (raw.length > MAX_LENGTH) return { ok: false, reason: "地址过长" };
  // 空白字符是 shell / 配置文件里最常见的注入缝隙,一律拒绝
  if (/\s/.test(raw)) return { ok: false, reason: "地址里不能有空格" };

  // 纯端口:7890
  if (/^\d{2,5}$/.test(raw)) {
    const port = parsePort(raw);
    if (port === null) return { ok: false, reason: "端口需在 1–65535 之间" };
    return { ok: true, value: `http://127.0.0.1:${port}` };
  }

  // host:port(host 允许域名、IPv4、localhost)
  if (/^[A-Za-z0-9._-]+:\d{2,5}$/.test(raw)) {
    const port = parsePort(raw.slice(raw.lastIndexOf(":") + 1));
    if (port === null) return { ok: false, reason: "端口需在 1–65535 之间" };
    return { ok: true, value: `http://${raw}` };
  }

  // 带协议的完整地址
  const match = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/(.+)$/.exec(raw);
  if (match) {
    const scheme = match[1].toLowerCase();
    if (!ALLOWED_SCHEMES.has(scheme)) {
      return { ok: false, reason: `不支持的协议 ${scheme}` };
    }
    return { ok: true, value: raw.replace(/\/+$/, "") };
  }

  return {
    ok: false,
    reason: "无法识别,试试 7890 或 127.0.0.1:7890",
  };
}

/** 两份快照是否等价(用于判断「是不是我们写的那份值」) */
export function sameSnapshot(a: GitProxySnapshot, b: GitProxySnapshot): boolean {
  if (a.state !== b.state) return false;
  if (a.values.length !== b.values.length) return false;
  return a.values.every((v, i) => v === b.values[i]);
}
