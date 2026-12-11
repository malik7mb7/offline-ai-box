# Changelog

All notable changes to offline-ai-box are listed here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.0] - 2026-12-11

### Added

- `size`: model pick for this machine's RAM and GPU memory, and a sizing table.
- `models`: curated small models for Arabic, with licence notes (non-commercial ones flagged).
- `check`: listening TCP sockets (UDP with `--udp`) beyond the chosen interface, read with the system tool by full path; unreadable output exits 3. Settings read from what runs (`--settings-file -` with `env` or `systemctl show`, `--container`), with each program's own true/false rules; Ollama cloud models; Docker Engine 28.0.0 or newer.
- `config`: recommended settings for Ollama, Open WebUI and llama-server.
- `hash` and `verify`: SHA-256 lists of model files in `sha256sum` format; `verify` reads only inside the list's folder.
- Templates: Docker Compose file with images pinned by digest, settings file, family Modelfile.
- Setup guide in English and formal Arabic.
- `check`: an IPv6 address is compared in its short form, so `--interface 2001:DB8:0::10` matches a socket on `[2001:db8::10]`.
- `check`: a `# comment` after a quoted value in a settings file is ignored.
- `check`: `LLAMA_ARG_HOST` may list several addresses separated by commas; the worst one decides.
- `check`: a problem found (exit code 1) wins over a part that could not be checked (exit code 3), as in model-license-checker.
- `check`: Docker installed as a snap (`/snap/bin/docker`) is found. Podman is not detected.
- `models`: Gemma is listed as commercial use "yes, use restrictions", the same answer model-license-checker gives.
- The version is read from `package.json`.
