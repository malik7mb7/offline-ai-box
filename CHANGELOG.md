# Changelog

All notable changes to offline-ai-box are listed here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.0]

### Added

- `size`: model pick for this machine's RAM and GPU memory, and a sizing table.
- `models`: curated small models for Arabic, with licence notes (non-commercial ones flagged).
- `check`: listening TCP sockets (UDP with `--udp`) beyond the chosen interface, read with the system tool by full path; unreadable output exits 3. Settings read from what runs (`--settings-file -` with `env` or `systemctl show`, `--container`), with each program's own true/false rules; Ollama cloud models; Docker Engine 28.0.0 or newer.
- `config`: recommended settings for Ollama, Open WebUI and llama-server.
- `hash` and `verify`: SHA-256 lists of model files in `sha256sum` format; `verify` reads only inside the list's folder.
- Templates: Docker Compose file with images pinned by digest, settings file, family Modelfile.
- Setup guide in English and formal Arabic.
