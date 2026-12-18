// 应用底色的单一事实来源：Main 用它设 BrowserWindow.backgroundColor（避免启动闪白），
// Renderer 由 main.tsx 注入为 CSS 变量 --app-bg（styles.css 引用）。改颜色只改这里。

/** 应用底色。 */
export const APP_BACKGROUND = "#1e1e1e";

/** 注入给 Renderer 的 CSS 变量名，与 styles.css 中的用法一致。 */
export const APP_BACKGROUND_VAR = "--app-bg";