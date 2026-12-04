"use client";

import { useEffect, useId, useState } from "react";
import { normalizeApiKey, credentialScope, matchingPreset, presetConfig, providerPresets } from "@/lib/provider-catalog";
import type { ApiKeys, ProviderConfig } from "@/lib/types";

type PickerProps = {
  config: ProviderConfig;
  onChange: (config: ProviderConfig) => void;
  apiKeys: ApiKeys;
  onKeyChange: (scope: string, key: string) => void;
  configuredProviders?: string[];
  serverConfig?: ProviderConfig;
  hasServerKey?: boolean;
  savedKey?: { scope: string; hint: string };
  allowDemo?: boolean;
};

export function ProviderPicker({ config, onChange, apiKeys, onKeyChange, configuredProviders = [], serverConfig, hasServerKey, savedKey, allowDemo = true }: PickerProps) {
  const id = useId();
  const [models, setModels] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState<{ message: string; error?: boolean }>();
  const [serverKey, setServerKey] = useState<{ scope: string; hint: string }>();
  const preset = matchingPreset(config);
  const scope = credentialScope(config);
  const key = normalizeApiKey(apiKeys[scope] || "");
  const activeSaved = savedKey ?? serverKey;
  const saved = activeSaved && activeSaved.scope === scope ? activeSaved : undefined;
  const configured = (preset && configuredProviders.includes(preset.id)) || (hasServerKey && serverConfig?.provider === config.provider && credentialScope(serverConfig) === scope);
  const selection = config.provider === "demo" || config.provider === "ollama" ? config.provider : preset?.id || "custom";

  useEffect(() => { setModels([]); }, [scope]);
  useEffect(() => { setResult(undefined); }, [scope, config.model, key]);
  useEffect(() => {
    let active = true;
    const token = sessionStorage.getItem("dba-access-token");
    fetch("/api/config", { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then(response => response.ok ? response.json() : undefined)
      .then(body => { if (active && body?.savedKey) setServerKey(body.savedKey); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [scope]);

  async function check(action: "models" | "test") {
    setBusy(action); setResult(undefined);
    try {
      const token = sessionStorage.getItem("dba-access-token");
      const response = await fetch("/api/providers", { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ action, config, apiKeys: key ? { [scope]: key } : {} }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Provider request failed.");
      if (action === "models") {
        setModels(body.models);
        setResult({ message: body.models.length ? `${body.models.length} available models loaded. Select one below; JSON support is checked separately.` : "No compatible free models were listed. Enter a model ID from the provider's documentation." });
      } else setResult({ message: `Connection and JSON response verified: ${body.model} (${body.durationMs} ms). This does not prove a full design will succeed.` });
      if (key) setServerKey({ scope, hint: key.length <= 8 ? "saved key" : `saved key ending ${key.slice(-4)}` });
    } catch (error) { setResult({ message: error instanceof Error ? error.message : "Connection failed.", error: true }); }
    finally { setBusy(""); }
  }

  return <div className="provider-picker">
    <label className="field-label" htmlFor={`${id}-provider`}>Provider</label>
    <select id={`${id}-provider`} value={selection} disabled={Boolean(busy)} onChange={event => onChange(presetConfig(event.target.value))}>
      {allowDemo && <option value="demo">Offline example · no real AI</option>}
      {!allowDemo && config.provider === "demo" && <option value="demo" disabled>Choose a live provider</option>}
      {providerPresets.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      <option value="ollama">Ollama · local model</option><option value="custom">Custom OpenAI-compatible API</option>
    </select>
    {config.provider !== "demo" && <>
      <p className="helper-text">{preset?.note || "Use an OpenAI-compatible API with JSON-object chat completions. Enter the base URL, not the full chat/completions URL."}</p>
      <label className="field-label" htmlFor={`${id}-url`}>API base URL</label>
      <input id={`${id}-url`} type="url" required maxLength={300} value={config.baseUrl} onChange={event => onChange({ ...config, baseUrl: event.target.value })} />
      <label className="field-label" htmlFor={`${id}-key`}>Temporary API key <span>{preset?.anonymous || config.provider === "ollama" ? "Optional" : "Your own key required"}</span></label>
      <input id={`${id}-key`} type="password" autoComplete="off" maxLength={1000} value={key} onChange={event => onKeyChange(scope, normalizeApiKey(event.target.value))} placeholder={saved ? saved.hint : configured ? "Server key configured for this endpoint" : preset?.anonymous ? "Leave blank for anonymous access" : "Paste your personal provider API key"} />
      <p className="helper-text" aria-live="polite">{key ? "Using the temporary key for this endpoint; it overrides any server key. The last key you enter is saved on this server for every stage." : saved ? `Using the ${saved.hint} saved on this server. It is reused for every workflow stage.` : configured ? "Server key configured for this endpoint." : preset?.anonymous || config.provider === "ollama" ? "No API key required for this connection." : "No key entered for this endpoint. Paste your provider key above."}</p>
      {key && <button type="button" className="button button-secondary" disabled={Boolean(busy)} onClick={() => onKeyChange(scope, "")}>{configured ? "Use server key instead" : "Clear temporary key"}</button>}
      <p className="helper-text">Requests go to {scope || "the API base URL above"}. Changing only the model does not change the provider. Keys from the same account may share account credit. To use another provider, change the provider or API base URL and enter its matching key.</p>
      {preset && !preset.anonymous && <a className="provider-key-link" href={preset.keyUrl} target="_blank" rel="noreferrer noopener">Get your own {preset.name} key</a>}
      <label className="field-label" htmlFor={`${id}-model`}>Model identifier</label>
      <input id={`${id}-model`} value={config.model} maxLength={120} onChange={event => onChange({ ...config, model: event.target.value })} placeholder="Load models or enter the exact model ID" />
      {models.length > 0 && <><label className="field-label" htmlFor={`${id}-models`}>Available models</label><select id={`${id}-models`} value={models.includes(config.model) ? config.model : ""} onChange={event => onChange({ ...config, model: event.target.value })}><option value="" disabled>Select a model</option>{models.map(model => <option key={model} value={model}>{model}</option>)}</select></>}
      <div className="button-row provider-actions"><button type="button" className="button button-secondary" disabled={Boolean(busy)} onClick={() => void check("models")}>{busy === "models" ? "Loading models…" : "Load models"}</button><button type="button" className="button button-secondary" disabled={Boolean(busy) || !config.model.trim()} onClick={() => void check("test")}>{busy === "test" ? "Testing…" : "Test connection"}</button></div>
      {result && <p className={`provider-result ${result.error ? "provider-error" : ""}`} role={result.error ? "alert" : "status"}>{result.message}</p>}
      <p className="helper-text">Only the most recent key is kept, scoped to this exact API endpoint, and reused for every stage and workspace. It is stored on the server (data/provider-key.json, owner-only) and never written to browser storage. Free access can be rate-limited or unavailable.</p>
    </>}
  </div>;
}
