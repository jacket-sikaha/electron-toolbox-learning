import type { ReactNode } from "react";

/** 工具内错误横幅；bar=true 时带底部分隔线（顶部横幅用）。 */
export function ErrorBanner({ error, bar = true }: { error: string; bar?: boolean }) {
  return (
    <div className={`error tool-error${bar ? " tool-error--bar" : ""}`}>
      ⚠ {error}
    </div>
  );
}

/** 工具底部说明条。 */
export function ToolFooter({ children }: { children: ReactNode }) {
  return <div className="tool-footer">{children}</div>;
}

interface ProgressBarProps {
  label: string;
  detail: ReactNode;
  percent: number;
  color?: string;
  transition?: string;
  note?: ReactNode;
  className?: string;
}

/** 进度条：标签 + 数值 + 轨道 + 可选说明。 */
export function ProgressBar({
  label,
  detail,
  percent,
  color,
  transition,
  note,
  className,
}: ProgressBarProps) {
  return (
    <div className={className}>
      <div className="progress-head">
        <span>{label}</span>
        <span>{detail}</span>
      </div>
      <div className="progress-track">
        <div
          className="progress-fill"
          style={{ width: `${percent}%`, background: color, transition }}
        />
      </div>
      {note && <div className="progress-note">{note}</div>}
    </div>
  );
}