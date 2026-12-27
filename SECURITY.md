# Security policy

AntiLeak handles sensitive screen-sharing workflows, so security and leak bugs are a top priority.

## Supported versions

Only the latest release on `main` receives fixes during the `0.x` proof-of-concept phase.

- `0.1.x`: Supported.

## Reporting a vulnerability

Do not open a public GitHub issue for security bugs, private-tab leaks, origin-lock bypasses, or audio leaks.

Report vulnerabilities privately through GitHub Security Advisories:

[https://github.com/brbrpatapimm/AntiLeak/security/advisories/new](https://github.com/brbrpatapimm/AntiLeak/security/advisories/new)

Include as much of the following as you can:

- AntiLeak version (commit SHA or release tag) and Chrome version.
- OS and sharing target (for example Windows 11 with Discord or OBS Studio).
- Step-by-step reproduction steps.
- Whether the leak involves video, audio, origin locking, tab classification, or MV3 permissions.
- Any screenshots or logs with personal data removed.

## What to expect

Because AntiLeak is maintained by one developer, response times can vary. I will acknowledge reports as soon as I can, verify reproduction steps, and share a fix plan or workaround once confirmed. If a leak is caused by a Chromium or Windows per-process audio limitation rather than extension logic, I will document the limitation clearly and note whether a fallback applies.

## Disclosure notes

Wait until a fix or documented mitigation is available before posting exploit details publicly. Known PoC limitations around Windows per-process audio capture are tracked in [README.md](README.md) and [docs/TESTING.md](docs/TESTING.md).