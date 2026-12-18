import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";
import { rendererLog } from "./tools/renderer-log";
import { APP_BACKGROUND, APP_BACKGROUND_VAR } from "../shared/theme";

// 在 React 渲染前把应用底色注入 CSS 变量，与 Main 的 BrowserWindow.backgroundColor 同源。
document.documentElement.style.setProperty(APP_BACKGROUND_VAR, APP_BACKGROUND);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// 两层 rAF：第二帧开始时 React 建好的 DOM 已真正上屏，用于校验 ready-to-show 是否可信。
requestAnimationFrame(() => {
  requestAnimationFrame(() => {
    rendererLog.info(
      `[perf] renderer 首帧完成(performance.now=${Math.round(performance.now())}ms)`
    );
  });
});