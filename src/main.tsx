import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";
import { rendererLog } from "./tools/renderer-log";
import { APP_BACKGROUND, APP_BACKGROUND_VAR } from "../shared/theme";

// ── 阶段 7:把应用底色注入 CSS 变量 ────────────────────────────────────
// 必须在 React 渲染之前执行 —— 越早越好,因为在这之后 body 才有背景色。
// Main 进程用同一个常量给 BrowserWindow.backgroundColor,
// 两边数值同源,才不会出现「窗口底色和页面底色差一点点」的拼接感。
document.documentElement.style.setProperty(APP_BACKGROUND_VAR, APP_BACKGROUND);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// ── 阶段 7:报告「React 真的画到屏幕上了」的那一刻 ──────────────────────
//
// 为什么必须用两层 requestAnimationFrame?
//   createRoot().render() 是【异步调度】的 —— 刚调用完时 React 可能一个 DOM
//   都还没建。第一层 rAF 表示「浏览器准备画下一帧了」;等这一层回调执行完,
//   浏览器才真正把这一帧提交上屏。第二层 rAF 是【下一帧】的开始,此时可以
//   确定:上一次回调里 React 建好的 DOM,已经真的显示出来了。
//
// 这个点的用途是【校验 ready-to-show 是否可信】:
//   把日志里这一行的时间戳 与 [perf] ready-to-show 的时间戳对比 ——
//   如果 ready-to-show 反而更早,说明我们在内容还没出来时就把窗口 show() 了,
//   那个「防白屏」其实就等于白屏。先测量,再优化。
requestAnimationFrame(() => {
  requestAnimationFrame(() => {
    rendererLog.info(
      `[perf] renderer 首帧完成(performance.now=${Math.round(performance.now())}ms)`
    );
  });
});
