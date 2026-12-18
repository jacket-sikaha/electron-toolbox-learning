// electron/git-proxy.ts —— git 代理的 Main 侧实现
//
// ────────────────────────────────────────────────────────────────────────
// 设计原则:只暴露「域操作」,不暴露「任意命令执行」
//
// 一个很自然的懒办法是给 Renderer 开一个 runCommand(cmd, args) 通道,
// 让界面自己拼 git 命令。那等价于把整个进程执行能力交给渲染层 ——
// 只要 Renderer 出一个 XSS,攻击者就能跑任何程序。
//
// 所以这里的选择是:把能力收敛成三个语义化操作
//   status() / enable(address) / disable()
// 命令字符串、参数数组、执行目录全部留在 Main,永远不过 IPC。
//
// 这比「白名单命令」更强:白名单至少还允许调用方选命令,
// 而这里调用方连「调什么命令」这件事都没有话语权。
// ────────────────────────────────────────────────────────────────────────

import { app } from "electron";
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

import {
  normalizeProxyAddress,
  sameSnapshot,
  type GitProxyMode,
  type GitProxySnapshot,
  type GitProxyStatus,
  type GitProxyWarning,
} from "../shared/git-proxy";

const execFileAsync = promisify(execFile);

/** 真正被管理的键。工具的全部能力都围绕这一个键。 */
const KEY = "http.proxy";
/** 历史遗留键:git 不读它,只用于提示用户。 */
const LEGACY_KEY = "https.proxy";

/** 状态文件的磁盘形态。字段全部可选,因为旧文件/损坏文件都可能缺字段。 */
interface StateFile {
  original?: GitProxySnapshot;
  last?: string;
  mode?: "proxy" | "default";
}

const UNSET: GitProxySnapshot = { state: "unset", values: [] };

// ────────────────────────────────────────────────────────────────────────
// git 调用
// ────────────────────────────────────────────────────────────────────────

interface GitResult {
  code: number;
  stdout: string;
  stderr: string;
}

function statePath(): string {
  // userData 是 Electron 为本应用分配的私有目录,和安装位置解耦。
  // 不写 ~/.git-proxy.json 的原因:用户换安装位置、多版本共存时,
  // 状态应该跟着「这个应用」走,而不是跟着「这台机器的某个用户」走。
  return join(app.getPath("userData"), "git-proxy-state.json");
}

/**
 * 执行 git 并【永不 reject】。
 *
 * execFile 默认不开 shell:参数以数组形式传入,不存在引号/分号拼接,
 * 这是避免命令注入的根本手段(而不是靠转义字符串)。
 */
async function runGit(args: string[]): Promise<GitResult> {
  try {
    const { stdout, stderr } = await execFileAsync("git", args, {
      encoding: "utf8",
      windowsHide: true,
      timeout: 8000,
      maxBuffer: 1024 * 1024,
    });
    return { code: 0, stdout, stderr };
  } catch (err) {
    const e = err as {
      code?: number | string;
      message?: string;
      stdout?: string;
      stderr?: string;
    };

    // 进程根本没起来:最常见的是没装 Git / 不在 PATH 里
    if (e.code === "ENOENT") {
      throw new Error(
        "找不到 git。请先安装 Git for Windows,并确认 git 已加入 PATH。"
      );
    }
    if (e.code === "ETIMEDOUT") {
      throw new Error("git 命令超时(8 秒)。检查是否有 git 进程卡住。");
    }

    return {
      code: typeof e.code === "number" ? e.code : -1,
      stdout: e.stdout ?? "",
      stderr: e.stderr ?? e.message ?? "",
    };
  }
}

/**
 * 读一个键,区分三种形态。
 *
 * git 的退出码语义在这里很关键:
 *   0 → 找到了(可能是一个空字符串)
 *   1 → 键不存在
 *   其它 → 真的出错了,不能当成「没有」
 */
async function readKey(key: string): Promise<GitProxySnapshot> {
  const r = await runGit(["config", "--global", "--get-all", key]);

  if (r.code === 1) return { state: "unset", values: [] };
  if (r.code !== 0) {
    throw new Error(`读取 ${key} 失败:${r.stderr.trim() || `退出码 ${r.code}`}`);
  }

  // 末尾换行是 git 的常规输出,去掉它才能区分「空值」和「一个值」
  const text = r.stdout.replace(/\r?\n$/, "");
  if (text === "") return { state: "empty", values: [""] };

  const values = text.split(/\r?\n/);
  if (values.length === 1 && values[0] === "") {
    return { state: "empty", values: [""] };
  }
  return { state: "value", values };
}

/** 把一份快照写回去。先清空再逐条 add,避免 --replace-all 遇到多值时报错。 */
async function writeKey(key: string, snap: GitProxySnapshot): Promise<void> {
  // 键不存在时 unset-all 返回 5,这是预期内的,不是错误
  await runGit(["config", "--global", "--unset-all", key]);

  if (snap.state === "unset") return;

  const values = snap.state === "empty" ? [""] : snap.values;
  for (const value of values) {
    const r = await runGit(["config", "--global", "--add", key, value]);
    if (r.code !== 0) {
      throw new Error(`写入 ${key} 失败:${r.stderr.trim() || `退出码 ${r.code}`}`);
    }
  }
}

// ────────────────────────────────────────────────────────────────────────
// 状态文件:原子写,坏了也不崩
// ────────────────────────────────────────────────────────────────────────

interface LoadedState {
  state: StateFile;
  recovered: boolean;
}

async function loadState(): Promise<LoadedState> {
  const path = statePath();
  let raw: string;

  try {
    raw = await fs.readFile(path, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return { state: {}, recovered: false };
    }
    throw err;
  }

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return { state: {}, recovered: true };
    return { state: parsed as StateFile, recovered: false };
  } catch {
    // 损坏的文件不要直接覆盖 —— 先留一份现场,再当作空状态继续
    try {
      await fs.rename(path, `${path}.broken`);
    } catch {
      /* 备份失败也不该阻止工具启动 */
    }
    return { state: {}, recovered: true };
  }
}

async function saveState(state: StateFile): Promise<void> {
  const path = statePath();
  const tmp = `${path}.tmp`;
  // 先写临时文件再 rename:避免写入过程中断电留下半个 JSON
  await fs.writeFile(tmp, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  await fs.rename(tmp, path);
}

// ────────────────────────────────────────────────────────────────────────
// 状态推导
// ────────────────────────────────────────────────────────────────────────

function computeMode(
  effective: GitProxySnapshot,
  state: StateFile
): GitProxyMode {
  // 没有值 → 一定是直连
  if (effective.state === "unset") return "direct";

  // 是本工具上次写入的值 → proxy
  if (state.mode === "proxy" && typeof state.last === "string") {
    if (effective.state === "value" && effective.values.length === 1) {
      if (effective.values[0] === state.last) return "proxy";
    }
    if (effective.state === "empty" && state.last === "") return "proxy";
  }

  // 等于接管前的原值 → restored(典型场景:公司代理)
  if (state.original && sameSnapshot(effective, state.original)) {
    return "restored";
  }

  // 其它情况:值在,但不是我们认识的任何一份 → 被外部改过
  return "unmanaged";
}

function computeWarnings(
  effective: GitProxySnapshot,
  legacy: GitProxySnapshot,
  state: StateFile,
  recovered: boolean
): GitProxyWarning[] {
  const warnings: GitProxyWarning[] = [];

  if (legacy.state !== "unset") warnings.push("legacy-https-proxy");

  // 上次说「已接管」,但现在键没了 —— 有人在外面清掉了
  if (state.mode === "proxy" && effective.state === "unset") {
    warnings.push("proxy-removed-externally");
  }

  // 处于「已恢复」状态,但当前值既不是原值也不是空 —— 被改过
  if (
    state.mode === "default" &&
    effective.state !== "unset" &&
    state.original &&
    !sameSnapshot(effective, state.original)
  ) {
    warnings.push("changed-externally");
  }

  if (recovered) warnings.push("state-recovered");

  return warnings;
}

// ────────────────────────────────────────────────────────────────────────
// 对外的三个操作
// ────────────────────────────────────────────────────────────────────────

export async function readGitProxyStatus(): Promise<GitProxyStatus> {
  const version = await runGit(["--version"]);
  if (version.code !== 0) {
    throw new Error("无法执行 git --version,请检查 Git 安装。");
  }

  const [effective, legacy, loaded] = await Promise.all([
    readKey(KEY),
    readKey(LEGACY_KEY),
    loadState(),
  ]);

  return {
    mode: computeMode(effective, loaded.state),
    effective,
    original: loaded.state.original ?? null,
    last: loaded.state.last ?? null,
    legacy,
    warnings: computeWarnings(
      effective,
      legacy,
      loaded.state,
      loaded.recovered
    ),
    gitVersion: version.stdout.trim(),
    statePath: statePath(),
  };
}

export async function enableGitProxy(rawAddress: string): Promise<GitProxyStatus> {
  const normalized = normalizeProxyAddress(rawAddress);
  if (!normalized.ok) {
    throw new Error(normalized.reason);
  }

  // ⚠ 顺序要紧:必须在写入之前采样,否则「原值」会被我们自己的值污染
  const before = await readKey(KEY);
  const loaded = await loadState();
  const state = loaded.state;

  if (!state.original) {
    state.original = before; // 只在第一次接管时快照,之后永不覆盖
  }

  // 接管一个和当前值相同的外部代理时,没必要真的删了再写 ——
  // 那会在 git 并发读取时留下一个极短的空窗。值一样就跳过写入。
  const target: GitProxySnapshot = {
    state: "value",
    values: [normalized.value],
  };
  if (!sameSnapshot(before, target)) {
    await writeKey(KEY, target);
  }

  state.mode = "proxy";
  state.last = normalized.value;
  await saveState(state);

  return readGitProxyStatus();
}

export async function disableGitProxy(): Promise<GitProxyStatus> {
  const current = await readKey(KEY);
  const loaded = await loadState();
  const state = loaded.state;

  if (!state.original) {
    // 从未接管过,但用户主动点了「直连」:
    // 把当前值记成「上次输入」,然后把原值视为空 —— 与原始脚本语义一致。
    if (current.state === "value" && current.values.length > 0) {
      state.last = current.values[current.values.length - 1];
    }
    state.original = UNSET;
  }

  // 已经是原值了就不动配置,避免无意义的 unset + add
  if (!sameSnapshot(current, state.original)) {
    await writeKey(KEY, state.original);
  }

  state.mode = "default";
  await saveState(state);

  return readGitProxyStatus();
}
