"use client";

import { useEffect, useId, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export function Diagram({ source }: { source: string }) {
  const id = `diagram${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const [svg, setSvg] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setSvg(""); setError("");
    import("mermaid").then(async ({ default: mermaid }) => {
      mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: "base", themeVariables: { primaryColor: "#f3f7ee", primaryTextColor: "#263b2a", primaryBorderColor: "#a3b596", lineColor: "#82917d", fontFamily: "Arial, sans-serif", fontSize: "13px" }, er: { useMaxWidth: true } });
      const result = await mermaid.render(id, source);
      if (active) setSvg(result.svg);
    }).catch(reason => { if (active) setError(String(reason)); });
    return () => { active = false; };
  }, [id, source]);
  return <div className="diagram-view" aria-label="Entity relationship diagram">{svg ? <div dangerouslySetInnerHTML={{ __html: svg }} /> : error ? <><p>Diagram could not render. Source is available:</p><pre>{source}</pre><small>{error}</small></> : <div className="diagram-loading"><span className="spinner" /> Rendering relationship map…</div>}</div>;
}

function ArtifactImage({ src, alt }: { src: string; alt: string }) {
  const [resolved, setResolved] = useState(src);
  useEffect(() => {
    if (!src.startsWith("/api/")) { setResolved(src); return; }
    let objectUrl = "";
    let active = true;
    const token = sessionStorage.getItem("dba-access-token") || "";
    fetch(src, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then(response => response.ok ? response.blob() : Promise.reject(new Error("Artifact image unavailable.")))
      .then(blob => { if (!active) return; objectUrl = URL.createObjectURL(blob); setResolved(objectUrl); })
      .catch(() => { if (active) setResolved(src); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [src]);
  return <img src={resolved} alt={alt} loading="lazy" />;
}

export default function Markdown({ content, artifactBase }: { content: string; artifactBase?: string }) {
  const resolve = (src: unknown) => {
    if (typeof src !== "string") return undefined;
    if (!artifactBase || /^(?:[a-z]+:|\/|#)/i.test(src)) return src;
    return artifactBase + src;
  };
  return <div className="markdown"><ReactMarkdown remarkPlugins={[remarkGfm]} components={{
    pre: ({ children }) => <div className="code-container">{children}</div>,
    code: ({ className, children }) => className?.includes("language-mermaid") ? <Diagram source={String(children).trim()} /> : className ? <pre><code className={className}>{children}</code></pre> : <code>{children}</code>,
    a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer noopener">{children}</a>,
    img: ({ src, alt }) => {
      const value = resolve(src);
      return value ? <ArtifactImage src={value} alt={alt ?? ""} /> : null;
    },
  }}>{content}</ReactMarkdown></div>;
}
