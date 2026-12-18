import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// base 走环境变量:
//   本地        VITE_BASE 不设 → "/"
//   GitHub 项目页 VITE_BASE=/electron-toolbox-learning/
//   以后绑自定义域名再改回 "/"
export default defineConfig({
  base: process.env.VITE_BASE ?? "/",
  plugins: [react(), tailwindcss()],
});
