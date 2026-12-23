"use client";

import * as React from "react";
import { ArrowUpRight } from "lucide-react";
import type { SettingsPanelContext } from "./settings-types";

export default function UpdatesPanel({ ctx }: { ctx: SettingsPanelContext }) {
  const { releaseInfo } = ctx;

  return (
    <>
<section className="border-t border-line pt-5">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-[12.5px] font-medium text-ink">What&apos;s new</h3>
                    <a
                      href="https://github.com/sarvkk/mellon/releases"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11.5px] text-dim transition-colors hover:text-ink"
                    >
                      Release notes
                      <ArrowUpRight className="h-3 w-3" />
                    </a>
                  </div>
                  {releaseInfo && releaseInfo.entries.length > 0 ? (
                    <div className="mt-2.5 space-y-2.5">
                      {releaseInfo.entries.slice(0, 2).map((entry) => (
                        <div
                          key={`${entry.version}-${entry.date ?? ""}`}
                          className="rounded-lg border border-line bg-canvas/55 px-4 py-3"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <span className="font-mono text-[11.5px] font-medium text-ink">
                              v{entry.version}
                            </span>
                            {entry.date && (
                              <span className="text-[11px] text-dim">{entry.date}</span>
                            )}
                          </div>
                          <div className="mt-2 space-y-2">
                            {entry.sections.map((group) => (
                              <div key={group.title}>
                                <div className="text-[10.5px] font-medium uppercase tracking-[0.08em] text-dim">
                                  {group.title}
                                </div>
                                <ul className="mt-1 space-y-1">
                                  {group.items.slice(0, 4).map((item, index) => (
                                    <li
                                      key={`${group.title}-${index}`}
                                      className="flex gap-2 text-[11.5px] leading-relaxed text-ink"
                                    >
                                      <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-brand/70" />
                                      <span>{item}</span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-2 text-[11.5px] text-dim">
                      No release notes bundled with this build.
                    </p>
                  )}
                </section>
    </>
  );
}
