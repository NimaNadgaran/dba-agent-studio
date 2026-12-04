import type { NextConfig } from "next";

const config: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "sql.js", "playwright", "playwright-core"],
  outputFileTracingIncludes: {
    "/*": ["./prompts/**/*", "./node_modules/sql.js/dist/sql-wasm.wasm", "./node_modules/@electric-sql/pglite/dist/**/*", "./node_modules/mermaid/dist/mermaid.min.js", "./node_modules/playwright/**/*", "./node_modules/playwright-core/**/*"],
  },
  async headers() {
    return [{ source: "/(.*)", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "same-origin" },
      { key: "X-Frame-Options", value: "DENY" },
    ] }];
  },
};

export default config;
