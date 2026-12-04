import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Browser } from "playwright";
import { validateMermaid } from "./diagram-contract";
import { AppError } from "./types";

let browserPromise: Promise<Browser> | undefined;

function browserCandidates() {
  const candidates = [process.env.CHROME_PATH, process.env.PUPPETEER_EXECUTABLE_PATH].filter((value): value is string => Boolean(value));
  if (process.platform === "win32") candidates.push(
    path.join(process.env.PROGRAMFILES || "C:\\Program Files", "Google\\Chrome\\Application\\chrome.exe"),
    path.join(process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)", "Google\\Chrome\\Application\\chrome.exe"),
    path.join(process.env.LOCALAPPDATA || "", "Google\\Chrome\\Application\\chrome.exe"),
    path.join(process.env.PROGRAMFILES || "C:\\Program Files", "Microsoft\\Edge\\Application\\msedge.exe"),
    path.join(process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)", "Microsoft\\Edge\\Application\\msedge.exe"),
  );
  else if (process.platform === "darwin") candidates.push("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "/Applications/Chromium.app/Contents/MacOS/Chromium");
  else candidates.push("/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser");
  return [...new Set(candidates.filter(value => value && existsSync(value)))];
}

async function launchBrowser(): Promise<Browser> {
  const { chromium } = await import("playwright");
  try {
    return await chromium.launch({ headless: true });
  } catch {
    for (const executablePath of browserCandidates()) {
      try { return await chromium.launch({ headless: true, executablePath }); } catch { /* try the next installed browser */ }
    }
  }
  throw new AppError("No local browser is available to compile the Mermaid diagram. Install Chrome/Edge or run 'npx playwright install chromium', then retry.", 503);
}

export async function closeDiagramRenderer() {
  const current = browserPromise;
  browserPromise = undefined;
  if (current) await current.then(browser => browser.close()).catch(() => undefined);
}

async function getBrowser(): Promise<Browser> {
  if (!browserPromise) {
    browserPromise = launchBrowser().then(browser => {
      browser.on("disconnected", () => { browserPromise = undefined; });
      return browser;
    });
    browserPromise.catch(() => { browserPromise = undefined; });
  }
  return browserPromise;
}

let mermaidRuntime: Promise<string> | undefined;
function getMermaidRuntime() {
  mermaidRuntime ??= readFile(path.join(process.cwd(), "node_modules", "mermaid", "dist", "mermaid.min.js"), "utf8");
  return mermaidRuntime;
}

export async function renderMermaidPng(source: string): Promise<Buffer> {
  const mermaid = validateMermaid(source);
  const runtime = await getMermaidRuntime();
  const browser = await getBrowser();
  const page = await browser.newPage({ viewport: { width: 1600, height: 1200 }, deviceScaleFactor: 2 });
  try {
    await page.setContent("<!doctype html><html><head><style>html,body{margin:0;background:#fff}#frame{display:inline-block;padding:24px;background:#fff}svg{display:block;max-width:none!important}</style></head><body><div id=\"frame\"><div id=\"host\"></div></div></body></html>");
    await page.addScriptTag({ content: runtime });
    const size = await page.evaluate(async (diagram: string) => {
      const api = (window as unknown as { mermaid: { initialize: (config: unknown) => void; render: (id: string, source: string) => Promise<{ svg: string }> } }).mermaid;
      api.initialize({ startOnLoad: false, securityLevel: "strict", theme: "base", themeVariables: { primaryColor: "#f3f7ee", primaryTextColor: "#263b2a", primaryBorderColor: "#a3b596", lineColor: "#82917d", fontFamily: "Arial, sans-serif", fontSize: "13px" }, er: { useMaxWidth: false } });
      const result = await api.render("dba-diagram", diagram);
      const host = document.getElementById("host");
      if (!host) throw new Error("Diagram host missing.");
      host.innerHTML = result.svg;
      const svg = host.querySelector("svg");
      const box = svg?.getBoundingClientRect();
      if (!box?.width || !box?.height) throw new Error("Mermaid returned an empty diagram.");
      return { width: Math.ceil(box.width), height: Math.ceil(box.height) };
    }, mermaid);
    if (size.width > 12000 || size.height > 12000) throw new AppError("The rendered diagram exceeds the 12000px image limit. Reduce the number of tables or split the design.");
    await page.setViewportSize({ width: Math.min(12080, size.width + 80), height: Math.min(12080, size.height + 80) });
    const png = await page.locator("#frame").screenshot({ type: "png" });
    if (png.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") throw new AppError("The local renderer did not return a valid PNG image.");
    if (png.length > 12 * 1024 * 1024) throw new AppError("The rendered diagram exceeds the 12 MB image limit.");
    return png;
  } catch (error) {
    if (error instanceof AppError) throw error;
    const message = error instanceof Error ? error.message.split("\n")[0] : String(error);
    throw new AppError(`Mermaid could not compile the diagram: ${message.slice(0, 500)}. The source was not saved; click Draw image to retry.`, 502);
  } finally {
    await page.close().catch(() => undefined);
  }
}
