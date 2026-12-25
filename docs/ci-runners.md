# CI Runners Evaluation & Activation Guide

Mellon's GitHub Actions workflows default to stock GitHub-hosted runners (`ubuntu-latest`, `macos-latest`, `windows-latest`) and support instant, zero-code switching to faster runner platforms via GitHub repository variables.

## Platform Evaluation: Blacksmith vs. Depot vs. Stock GitHub Actions

| Platform | Linux 2-vCPU Rate | Monthly Base | Boot & Hardware | Best Fit for Mellon |
| --- | ---: | ---: | --- | --- |
| **Stock GitHub Actions** | $0.006–$0.008/min (free on public repos) | $0 | Standard Azure VMs, slower disk I/O | Free baseline; slow Next.js builds (~110–183s) and Electron packaging (~130s) |
| **Blacksmith** *(Recommended)* | **$0.004/min** (+ free tier) | **$0** (pay-as-you-go) | <3s microVM boot, bare-metal CPU + NVMe, faster cache fabric, native macOS runners (`blacksmith-6vcpu-macos-*`) | **Best fit** — Mellon's bottlenecks are CPU/I/O-bound (`next build`, `tsc`, Playwright, `electron-builder`), with zero Docker builds. Same platform used by `pingdotgg/t3code`. |
| **Depot** | $0.006/min | ~$20/mo+ | 10–45s boot; specialized remote BuildKit for Docker | Better for Docker-heavy pipelines; unnecessary base fee for Mellon's non-Docker Electron/Next.js stack |

## Enabling Blacksmith Runners

1. Install the **Blacksmith** GitHub App on `sarvkk/mellon` at `https://blacksmith.sh`.
2. In **Settings → Secrets and variables → Actions → Variables**, add:
   - `CI_RUNNER_LINUX` = `blacksmith-4vcpu-ubuntu-2404` (or `blacksmith-8vcpu-ubuntu-2404` for maximum speed)
   - `CI_RUNNER_MACOS` = `blacksmith-6vcpu-macos-15` (or current Blacksmith macOS label)
   - *(Optional)* `CI_RUNNER_WINDOWS` = `windows-latest`

## Instant Rollback

Delete or clear any `CI_RUNNER_*` repository variable to immediately fall back to stock GitHub Actions runners with no workflow edits.
