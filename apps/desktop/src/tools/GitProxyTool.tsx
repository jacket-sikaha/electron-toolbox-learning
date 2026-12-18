// GitProxyTool.tsx —— git 全局代理开关。
// 这是唯一会写 ~/.gitconfig 的工具，因此界面用单主按钮表达将执行的动作，
// 并在右栏用 +/- diff 预览即将发生的写入。
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  GitProxyMode,
  GitProxySnapshot,
  GitProxyStatus,
  GitProxyWarning,
  ToolProps,
} from "./types";
import { normalizeProxyAddress } from "../../shared/git-proxy";
import { rendererLog } from "./renderer-log";
import "./git-proxy.css";

const READOUT_WORD: Record<GitProxyMode, string> = {
  direct: "DIRECT",
  proxy: "PROXY",
  restored: "RESTORED",
  unmanaged: "UNMANAGED",
};

const LAMP_TEXT: Record<GitProxyMode, string> = {
  direct: "直连",
  proxy: "代理中",
  restored: "已恢复",
  unmanaged: "未托管",
};

const WARNING_COPY: Record<
  GitProxyWarning,
  { text: string; tone: "note" | "warn" }
> = {
  "legacy-https-proxy": {
    text: "配置里还有一个 https.proxy。git 并不读取这个键,它不会影响任何请求,可以留着。",
    tone: "note",
  },
  "proxy-removed-externally": {
    text: "本工具上次写入的代理已不在配置里 —— 可能被别的程序或命令清掉了。",
    tone: "warn",
  },
  "changed-externally": {
    text: "http.proxy 在接管之外被改动过,当前值和记录对不上。",
    tone: "warn",
  },
  "state-recovered": {
    text: "状态文件损坏,已备份成 .broken。接管历史从空开始,但当前配置没有被改动。",
    tone: "warn",
  },
};

function snapshotText(snapshot: GitProxySnapshot | null): string {
  if (!snapshot) return "—";
  if (snapshot.state === "unset") return "(未设置)";
  if (snapshot.state === "empty") return "(空字符串)";
  return snapshot.values.join("  |  ");
}

/** 单值视图:git 里这个键实际生效的那一个值。null = 键不存在。 */
function singleValue(snapshot: GitProxySnapshot): string | null {
  if (snapshot.state === "unset") return null;
  if (snapshot.state === "empty") return "";
  return snapshot.values[0] ?? "";
}

function quote(value: string): string {
  return value === "" ? '""' : value;
}

interface DiffLine {
  sign: "+" | "-" | " ";
  text: string;
}

/** 路由图:直连是一条直线,经代理时向下折一个 U。 */
function Route({
  mode,
  value,
}: {
  mode: GitProxyMode;
  value: string | null;
}) {
  return (
    <div className="gp-route" data-mode={mode} aria-hidden="true">
      <span className="gp-node gp-node--git">git</span>
      <div className="gp-track">
        <span className="gp-seg gp-seg--a" />
        <span className="gp-seg gp-seg--b" />
        <span className="gp-seg gp-seg--c" />
        <div className="gp-detour">
          <span className="gp-leg gp-leg--l" />
          <span className="gp-leg gp-leg--r" />
          <span className="gp-detour-baseline" />
          <div className="gp-box">
            <b>PROXY</b>
            <span>{value === null ? "—" : quote(value)}</span>
          </div>
        </div>
      </div>
      <span className="gp-node gp-node--remote">remote</span>
    </div>
  );
}

export function GitProxyTool({ ctx }: ToolProps) {
  const api = ctx.gitProxy!;

  const [status, setStatus] = useState<GitProxyStatus | null>(null);
  const [address, setAddress] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "load" | "apply" | "disable">(null);
  const [preview, setPreview] = useState<null | "apply" | "disable">(null);
  const seeded = useRef(false);

  const refresh = useCallback(async () => {
    setBusy("load");
    try {
      const next = await api.status();
      setStatus(next);
      setError(null);
      if (!seeded.current) {
        seeded.current = true;
        setAddress(
          next.last ??
            singleValue(next.effective) ??
            "127.0.0.1:7890"
        );
      }
    } catch (e) {
      const message = (e as Error).message;
      setError(message);
      rendererLog.error("GitProxyTool: 读取失败", e);
    } finally {
      setBusy(null);
    }
  }, [api]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const mode = status?.mode ?? "direct";
  const effectiveValue = status ? singleValue(status.effective) : null;

  const normalized = useMemo(() => normalizeProxyAddress(address), [address]);
  const nextValue = normalized.ok ? normalized.value : null;
  const pending = nextValue !== null && nextValue !== effectiveValue;

  // 主按钮此刻代表哪个动作。它决定按钮文字,也决定配置预览显示哪一段 diff。
  const action: "apply" | "disable" =
    mode === "proxy" && !pending ? "disable" : "apply";

  const primaryLabel = (() => {
    if (busy === "apply") return "写入中…";
    if (busy === "disable") return "恢复中…";
    if (mode === "proxy") {
      if (pending) return "更新地址";
      return status?.original?.state === "value" ? "恢复原值" : "关闭代理";
    }
    if (mode === "unmanaged" && nextValue === effectiveValue) return "接管代理";
    return "开启代理";
  })();

  const canRun =
    busy === null && (action === "disable" || nextValue !== null);

  const diff = useMemo<DiffLine[]>(() => {
    if (!status) return [];

    const current = singleValue(status.effective);
    const original = status.original ? singleValue(status.original) : null;

    if (preview === "disable") {
      const lines: DiffLine[] = [];
      if (current !== null) {
        lines.push({ sign: "-", text: `http.proxy = ${quote(current)}` });
      }
      if (original !== null) {
        lines.push({ sign: "+", text: `http.proxy = ${quote(original)}` });
      }
      return lines.length > 0
        ? lines
        : [{ sign: " ", text: "http.proxy = (未设置)" }];
    }

    if (preview === "apply" && nextValue !== null) {
      if (current === nextValue) {
        return [{ sign: " ", text: `http.proxy = ${quote(nextValue)}` }];
      }
      const lines: DiffLine[] = [];
      if (current !== null) {
        lines.push({ sign: "-", text: `http.proxy = ${quote(current)}` });
      }
      lines.push({ sign: "+", text: `http.proxy = ${quote(nextValue)}` });
      return lines;
    }

    if (status.effective.state === "unset") {
      return [{ sign: " ", text: "http.proxy = (未设置)" }];
    }
    if (status.effective.state === "empty") {
      return [{ sign: " ", text: 'http.proxy = ""' }];
    }
    return status.effective.values.map((value) => ({
      sign: " " as const,
      text: `http.proxy = ${quote(value)}`,
    }));
  }, [status, preview, nextValue]);

  async function apply() {
    if (busy !== null || nextValue === null) return;
    setBusy("apply");
    setError(null);
    setResult(null);
    try {
      const next = await api.enable(address);
      setStatus(next);
      setAddress(next.last ?? nextValue);
      setResult(`已写入 ${nextValue}`);
    } catch (e) {
      setError((e as Error).message);
      rendererLog.error("GitProxyTool: 写入失败", e);
    } finally {
      setBusy(null);
    }
  }

  async function disable() {
    if (busy !== null) return;
    setBusy("disable");
    setError(null);
    setResult(null);
    try {
      const next = await api.disable();
      setStatus(next);
      setResult(
        next.effective.state === "unset"
          ? "已移除 http.proxy,git 现在走直连。"
          : `已恢复接管前的值 ${snapshotText(next.effective)}。`
      );
    } catch (e) {
      setError((e as Error).message);
      rendererLog.error("GitProxyTool: 恢复失败", e);
    } finally {
      setBusy(null);
    }
  }

  function run() {
    if (action === "disable") void disable();
    else void apply();
  }

  const subline = status ? (
    mode === "direct" ? (
      <>git 不带代理,直接连接远程。</>
    ) : mode === "proxy" ? (
      <>
        所有 https 请求都走{" "}
        <code>{quote(effectiveValue ?? "")}</code>。
      </>
    ) : mode === "restored" ? (
      <>
        已恢复成接管前的值 <code>{quote(effectiveValue ?? "")}</code>。
      </>
    ) : (
      <>
        <code>{quote(effectiveValue ?? "")}</code>{" "}
        不是本工具写入的,git 当前仍会用它。
      </>
    )
  ) : null;

  return (
    <div className="tool gp-root">
      <header className="tool-header">
        <h2>Git 代理</h2>
        <div className="gp-head">
          {status && (
            <span className="gp-lamp" data-mode={mode}>
              <i />
              {LAMP_TEXT[mode]}
            </span>
          )}
          <button
            className="gp-ghost"
            onClick={() => void refresh()}
            disabled={busy !== null}
          >
            {busy === "load" ? "读取中" : "刷新"}
          </button>
        </div>
      </header>

      {error && (
        <div className="gp-banner" role="alert">
          <b>操作失败</b>
          {error}
        </div>
      )}

      <div className="gp-scroll">
        {status ? (
          <div className="gp-grid">
            <section className="gp-main">
              <p className="gp-eyebrow">HTTP.PROXY</p>
              <h3 className="gp-readout">{READOUT_WORD[mode]}</h3>
              <p className="gp-sub">{subline}</p>

              <Route mode={mode} value={effectiveValue} />

              <p className="gp-label">代理地址</p>
              <div className="gp-row">
                <div
                  className="gp-field"
                  data-invalid={!normalized.ok && address.length > 0}
                >
                  <input
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && canRun) run();
                    }}
                    placeholder="127.0.0.1:7890"
                    spellCheck={false}
                    aria-label="代理地址"
                    aria-invalid={!normalized.ok && address.length > 0}
                  />
                  <span className="gp-hint">
                    {normalized.ok
                      ? `将写入 ${normalized.value}`
                      : normalized.reason}
                  </span>
                </div>
                <button
                  className="gp-primary"
                  onClick={run}
                  disabled={!canRun}
                  onPointerEnter={() => setPreview(action)}
                  onPointerLeave={() => setPreview(null)}
                  onFocus={() => setPreview(action)}
                  onBlur={() => setPreview(null)}
                >
                  {primaryLabel}
                </button>
              </div>

              <p className="gp-result" aria-live="polite">
                {busy === "load" && !result ? "正在读取 git 配置…" : result}
              </p>

            </section>

            <aside className="gp-record">
              <p className="gp-eyebrow">记录</p>

              <dl className="gp-rows">
                <div className="gp-row-item">
                  <dt>Effective</dt>
                  <dd data-empty={status.effective.state === "unset"}>
                    {snapshotText(status.effective)}
                  </dd>
                </div>
                <div className="gp-row-item">
                  <dt>Original</dt>
                  <dd
                    data-empty={status.original === null}
                    title={
                      status.original === null
                        ? "第一次开启代理时才会记录,用来在关闭时恢复"
                        : undefined
                    }
                  >
                    {status.original === null
                      ? "首次开启时记录"
                      : snapshotText(status.original)}
                  </dd>
                </div>
                <div className="gp-row-item">
                  <dt>Last used</dt>
                  <dd data-empty={status.last === null}>
                    {status.last === null ? "—" : status.last}
                  </dd>
                </div>
              </dl>

              <div className="gp-config">
                <div className="gp-config-head">
                  <span>~/.gitconfig</span>
                  <span>GLOBAL</span>
                </div>
                <pre>
                  {diff.map((line, i) => (
                    <div
                      className="gp-line"
                      data-sign={line.sign}
                      key={`${line.sign}-${i}`}
                    >
                      <span className="gp-gutter">{line.sign}</span>
                      <span className="gp-code">{line.text}</span>
                    </div>
                  ))}
                </pre>
              </div>

              {status.warnings.length > 0 && (
                <ul className="gp-notes">
                  {status.warnings.map((warning) => (
                    <li
                      className="gp-note"
                      data-tone={WARNING_COPY[warning].tone}
                      key={warning}
                    >
                      {WARNING_COPY[warning].text}
                    </li>
                  ))}
                </ul>
              )}

              <p className="gp-foot">
                关闭会恢复第一次开启前的值,不清空既有配置。
                <br />
                仓库内的 <code>--local</code> 配置优先级更高,这里管不到。
              </p>
            </aside>
          </div>
        ) : (
          <div className="gp-main">
            <p className="gp-sub">
              {error ? "读取失败,修好后点右上角「刷新」。" : "正在读取 git 配置…"}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
