"use client";

import * as React from "react";
import { AgentAvatar } from "@/components/beautiful-ui/AgentAvatar";
import { type ApiStandard, HTTP_PROVIDER_PRESETS, type HttpProviderId } from "@/lib/llm/providers";
import { Button } from "@/components/ui/button";
import { RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import type { SettingsPanelContext } from "./settings-types";
import { StyledSelect } from "./StyledSelect";

export default function ProvidersPanel({ ctx }: { ctx: SettingsPanelContext }) {
  const { httpProviders, liveModelsFor, onHttpProviderChange, onProbeHttpProvider, probeErrors, setShowApiKey, setTestingProvider, showApiKey, testingProvider } = ctx;
  const [keyStatus, setKeyStatus] = React.useState<{
    backend: string;
    providers: Record<HttpProviderId, boolean>;
  } | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    fetch("/api/secrets")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: {backend?: string; providers?: Record<HttpProviderId, boolean>} | null) => {
        if (!cancelled && data?.providers) {
          setKeyStatus({backend: data.backend || "encrypted-file", providers: data.providers});
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
              <div className="space-y-4">
                {(["local", "api"] as HttpProviderId[]).map((providerId) => {
                  const cfg = httpProviders[providerId];
                  const presets = HTTP_PROVIDER_PRESETS.filter((p) => p.target === providerId);
                  const liveCount = liveModelsFor(providerId).length;
                  const probeErr = probeErrors[providerId];
                  const isTesting = testingProvider === providerId;

                  return (
                    <div
                      key={providerId}
                      className="space-y-3 rounded-lg border border-line bg-canvas/55 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <AgentAvatar agentId={providerId} size="sm" />
                          <div>
                            <p className="text-[13px] font-medium text-ink">
                              {providerId === "local" ? "Local Models" : "API Provider"}
                            </p>
                            <p className="text-[11px] text-dim">
                              {cfg.label} · {cfg.standard}
                            </p>
                          </div>
                        </div>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={isTesting}
                          onClick={async () => {
                            setTestingProvider(providerId);
                            try {
                              await onProbeHttpProvider(providerId);
                            } finally {
                              setTestingProvider(null);
                            }
                          }}
                          className="h-7 text-[11.5px]"
                        >
                          <RefreshCw className={cn("h-3 w-3", isTesting && "animate-spin")} />
                          {isTesting ? "Testing…" : "Test & load models"}
                        </Button>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {presets.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() =>
                              onHttpProviderChange(providerId, {
                                ...cfg,
                                preset: preset.id,
                                label: preset.label,
                                standard: preset.standard,
                                baseUrl: preset.baseUrl,
                              })
                            }
                            title={preset.hint}
                            className={cn(
                              "rounded-md border px-2 py-1 text-[11px] transition-colors",
                              cfg.preset === preset.id
                                ? "border-brand bg-brand-soft font-medium text-ink"
                                : "border-line bg-panel text-dim hover:text-ink",
                            )}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <span className="mb-1 block text-[11px] text-dim">API standard</span>
                          <StyledSelect
                            ariaLabel={`${providerId} API standard`}
                            value={cfg.standard}
                            options={[
                              {
                                value: "openai-compatible",
                                label: "OpenAI-compatible",
                                description: "/v1/chat/completions",
                              },
                              {
                                value: "ollama",
                                label: "Ollama native",
                                description: "/api/chat",
                              },
                              {
                                value: "anthropic",
                                label: "Anthropic Messages",
                                description: "/v1/messages",
                              },
                            ]}
                            onValueChange={(next) =>
                              onHttpProviderChange(providerId, {
                                ...cfg,
                                standard: next as ApiStandard,
                              })
                            }
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] text-dim">Base URL</label>
                          <input
                            type="text"
                            value={cfg.baseUrl}
                            onChange={(e) =>
                              onHttpProviderChange(providerId, {
                                ...cfg,
                                baseUrl: e.target.value,
                              })
                            }
                            placeholder={
                              providerId === "local"
                                ? "http://127.0.0.1:11434"
                                : "https://openrouter.ai/api/v1"
                            }
                            className="h-8 w-full rounded-md border border-line bg-panel px-2.5 font-mono text-[11.5px] text-ink outline-none focus-visible:border-line-strong"
                          />
                        </div>

                        <div>
                          <div className="mb-1 flex items-center justify-between">
                            <label className="text-[11px] text-dim">
                              API key {providerId === "local" ? "(optional)" : "(or env var)"}
                            </label>
                            <button
                              type="button"
                              onClick={() => setShowApiKey((v) => !v)}
                              className="text-[10.5px] text-dim hover:text-ink"
                            >
                              {showApiKey ? "Hide" : "Show"}
                            </button>
                          </div>
                          <input
                            type={showApiKey ? "text" : "password"}
                            value={cfg.apiKey || ""}
                            onChange={(e) => {
                              const nextKey = e.target.value;
                              onHttpProviderChange(providerId, {
                                ...cfg,
                                apiKey: nextKey,
                              });
                              setKeyStatus((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      providers: {...prev.providers, [providerId]: Boolean(nextKey.trim())},
                                    }
                                  : prev,
                              );
                            }}
                            placeholder={
                              providerId === "local"
                                ? keyStatus?.providers.local && !cfg.apiKey
                                  ? "Stored in OS keychain — type to replace"
                                  : "Not required for local servers"
                                : keyStatus?.providers.api && !cfg.apiKey
                                  ? "Stored in OS keychain — type to replace"
                                  : "sk-or-v1-… (or OPENROUTER_API_KEY)"
                            }
                            className="h-8 w-full rounded-md border border-line bg-panel px-2.5 font-mono text-[11.5px] text-ink outline-none focus-visible:border-line-strong"
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] text-dim">
                            Custom model ID (optional)
                          </label>
                          <input
                            type="text"
                            value={cfg.customModel || ""}
                            onChange={(e) =>
                              onHttpProviderChange(providerId, {
                                ...cfg,
                                customModel: e.target.value,
                              })
                            }
                            placeholder={
                              providerId === "local"
                                ? "e.g. qwen2.5-coder:14b"
                                : "e.g. anthropic/claude-sonnet-4"
                            }
                            className="h-8 w-full rounded-md border border-line bg-panel px-2.5 font-mono text-[11.5px] text-ink outline-none focus-visible:border-line-strong"
                          />
                        </div>
                      </div>

                      <p className={cn("text-[11px]", probeErr ? "text-danger" : "text-dim")}>
                        {probeErr
                          ? probeErr
                          : liveCount > 0
                            ? `${liveCount} model${liveCount === 1 ? "" : "s"} available in the prompt bar model picker.`
                            : "Click “Test & load models” to fetch models from this endpoint."}
                      </p>
                    </div>
                  );
                })}
                <p className="text-[11.5px] text-dim">
                  API keys are stored in your {keyStatus?.backend === "os-keychain" ? "OS keychain" : "encrypted local secret store"}
                  {" "}(never in browser localStorage). Server env vars OPENROUTER_API_KEY,
                  OPENAI_API_KEY, ANTHROPIC_API_KEY, and MELLON_API_KEY also work.
                </p>
              </div>
    </>
  );
}
