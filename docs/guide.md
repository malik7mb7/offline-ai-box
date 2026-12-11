# Setting up an offline AI box

[العربية](guide.ar.md)

This guide turns one computer into a private "AI box" for a small office or a family. After setup it works with no internet: the models, the chat page and the settings all stay on the machine. Every step says what it does and why. Where something is an estimate or was not tested, the guide says so.

Facts in this guide were checked against official sources on 2026-12-11. Versions move quickly; check the links before you rely on a number.

## 1. What you get, and what you do not

You get:

- A local model runtime ([Ollama](https://docs.ollama.com/faq), MIT licence) with one or two models that handle Arabic.
- A chat page in the browser: [Open WebUI](https://docs.openwebui.com/) for an office with several accounts, or the chat page built into [llama.cpp's llama-server](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md) (MIT) for one computer.
- Settings that turn off cloud models, update checks and telemetry.
- A record of the SHA-256 hash of every model file, so you can prove later that nothing changed.
- `offline-ai-box check`, which shows any TCP socket that listens beyond the address you chose (UDP too with `--udp`). It reads sockets, not firewall rules.

You do not get:

- A content filter. The family profile in `templates/Modelfile.family` is a set of instructions to the model. A determined user can talk a model out of them.
- Answers as good as large cloud models. Small local models make mistakes, especially with facts, numbers and dialects. Check important answers.
- Legal advice about licences. The licence notes below are a summary with links.

## 2. Hardware sizing

Memory is what decides which model runs. A model needs about its file size, plus room for the conversation (the "KV cache"), plus a little for the runtime ([Hugging Face: GGUF](https://huggingface.co/docs/hub/gguf), [Ollama: context length](https://docs.ollama.com/context-length)). The tool works out the KV cache for each model from its own layers and key/value heads, as published in the model's `config.json`: 2 × layers × key/value heads × head size × 2 bytes × tokens. That is the f16 cache Ollama uses by default. On top it keeps 4 GB for the operating system and 1.5 GB for Open WebUI, adds 0.5 GB per model for the runtime, and leaves 10% free. The reserves are our estimates.

The conversation length matters. Ollama's default is 4096 tokens on a machine with less than 24 GiB of graphics memory ([Ollama: context length](https://docs.ollama.com/context-length)). For longer documents, set `OLLAMA_CONTEXT_LENGTH=8192` for the whole server, or `PARAMETER num_ctx 8192` in a Modelfile, and plan with `offline-ai-box size --context 8192`.

Run `offline-ai-box size` on the machine itself for its own numbers. The table below is for a computer with no graphics card, office use, Ollama's default 4096-token conversation and one chat at a time:

| RAM | Left for models (Open WebUI) | Pick with Open WebUI | Pick with the built-in chat page |
|---|---|---|---|
| 8 GB | 2.5 GB | `none` — no listed model fits next to Open WebUI | `phi4-mini` |
| 16 GB | 10.5 GB | `ministral-3:8b` | `ministral-3:14b` |
| 32 GB | 26.5 GB | `ministral-3:14b` | `ministral-3:14b` |
| 64 GB | 58.5 GB | `ministral-3:14b` | `ministral-3:14b` |

Notes:

- These are estimates. After you load a model, `ollama ps` shows the real memory use.
- On 8 GB with Open WebUI, even `qwen3:1.7b` needs about 2.6 GB with the 10% margin, more than the 2.5 GB left. Use the built-in chat page, or a shorter conversation (`--context 2048`).
- A graphics card with enough memory makes answers several times faster. `offline-ai-box size --vram 8` takes it into account and prefers a model that fits on the card.
- Several people chatting at once multiplies the conversation memory ([Ollama FAQ](https://docs.ollama.com/faq)). Use `--parallel 3` to plan for three at once.
- Disk: keep at least three times the size of your models free, for the models, a copy on a USB drive, and updates.
- 64 GB does not get a bigger pick because the list stops at 14B parameters: larger models are slow on a CPU. With a large graphics card, look at bigger models yourself.

## 3. Model picks and licences

`offline-ai-box models` prints this list. "Arabic" says where the publisher names Arabic: on the model card, only in a blog post, or not at all.

| Ollama tag | Download | Licence | Use in an office | Arabic |
|---|---|---|---|---|
| `qwen3:1.7b` | 1.4 GB | Apache-2.0 | Yes | Publisher blog |
| `phi4-mini` | 2.5 GB | MIT | Yes | On the card |
| `qwen3:4b` | 2.5 GB | Apache-2.0 | Yes | Publisher blog |
| `ministral-3:3b` | 3.0 GB | Apache-2.0 | Yes | On the card |
| `qwen3:8b` | 5.2 GB | Apache-2.0 | Yes | Publisher blog |
| `ministral-3:8b` | 6.0 GB | Apache-2.0 | Yes | On the card |
| `gemma3:12b` | 8.2 GB | Gemma Terms | Yes, with use restrictions: pass them on | Not named |
| `qwen3:14b` | 9.3 GB | Apache-2.0 | Yes | Publisher blog |
| `ministral-3:14b` | 9.1 GB | Apache-2.0 | Yes | On the card |
| `llama3.2:3b` | 2.0 GB | Llama 3.2 | With conditions: "Built with Llama", 700 million user limit | Not supported |
| `command-r7b-arabic` | 5.1 GB | CC-BY-NC-4.0 | **No: non-commercial only** | On the card |
| `aya-expanse:8b` | 5.1 GB | CC-BY-NC-4.0 | **No: non-commercial only** | On the card |

Sources: [Qwen3 8B card](https://huggingface.co/Qwen/Qwen3-8B), [Qwen3 blog](https://qwenlm.github.io/blog/qwen3/), [Phi-4-mini card](https://huggingface.co/microsoft/Phi-4-mini-instruct), [Ministral 3 8B card](https://huggingface.co/mistralai/Ministral-3-8B-Instruct-2512), [Gemma 3 card](https://huggingface.co/google/gemma-3-12b-it), [Gemma Terms](https://ai.google.dev/gemma/terms), [Llama 3.2 card](https://huggingface.co/meta-llama/Llama-3.2-3B-Instruct), [Command R7B Arabic card](https://huggingface.co/CohereLabs/c4ai-command-r7b-arabic-02-2025), [Cohere CC-BY-NC licence](https://cohere.com/cohere-labs-cc-by-nc-license), [Aya Expanse card](https://huggingface.co/CohereLabs/aya-expanse-8b), and the tag pages on [ollama.com/library](https://ollama.com/library).

Arabic-first models with no official Ollama tag (import them as in section 9):

- [Fanar-1-9B-Instruct](https://huggingface.co/QCRI/Fanar-1-9B-Instruct) (QCRI), Apache-2.0, 4096-token context. It is built on Gemma 2 9B, so the [Gemma Terms](https://ai.google.dev/gemma/terms) apply too: pass their use restrictions on.
- [Jais-2-8B-Chat](https://huggingface.co/inceptionai/Jais-2-8B-Chat) (Inception), Apache-2.0, 8192-token context. The download asks for your contact details.
- [ALLaM-7B-Instruct-preview](https://huggingface.co/humain-ai/ALLaM-7B-Instruct-preview) (SDAIA). The card is tagged Apache-2.0, but its LICENSE file could not be opened on 2026-12-11. Treat the licence as unknown until you read it.

For a full licence report on a model folder, use [model-license-checker](https://github.com/malik7mb7/model-license-checker).

## 4. Set up while you still have internet

1. Install Ollama from [ollama.com/download](https://ollama.com/download). Ollama listens on 127.0.0.1 port 11434 by default, and its API has no password ([Ollama: authentication](https://docs.ollama.com/api/authentication)).
2. Pull the models you picked, for example `ollama pull ministral-3:8b`.
3. For Open WebUI with Docker, install Docker Engine 28.0.0 or newer: before 28.0.0, other machines on the same network could reach ports published on 127.0.0.1 ([Docker 28 release notes](https://docs.docker.com/engine/release-notes/28/)). Pull the images now; `templates/compose.yaml` pins them by version and digest: `docker compose -f templates/compose.yaml --profile webui pull`. Open WebUI's image includes its default embedding and speech models; a fresh offline install can still fail on the first document upload if no embedding model is cached ([Open WebUI: offline mode](https://docs.openwebui.com/tutorials/maintenance/offline-mode/)). Upload one test document while you are online.
4. For llama-server instead, download the GGUF file yourself. Do not use `-hf` on the box: it downloads from the internet.
5. Record the hashes (section 7).

## 5. Turn off cloud, updates and telemetry

`offline-ai-box config` prints these settings; `templates/offline-ai-box.env` has the same lines.

| Setting | Value | Why | Source |
|---|---|---|---|
| `OLLAMA_HOST` | `127.0.0.1:11434` | The API has no password; keep it on this machine | [Ollama FAQ](https://docs.ollama.com/faq) |
| `OLLAMA_NO_CLOUD` | `1` | Turns off cloud models and web search (or `"disable_ollama_cloud": true` in `~/.ollama/server.json`) | [Ollama FAQ](https://docs.ollama.com/faq) |
| `OLLAMA_ORIGINS` | not `*` | `*` lets any web page in a browser call the API | [Ollama FAQ](https://docs.ollama.com/faq) |
| `LLAMA_ARG_HOST` | `127.0.0.1` | llama-server's default; keep it | [llama-server](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md) |
| `LLAMA_ARG_OFFLINE` | `1` | Uses only the local cache, no network | [llama-server](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md) |
| `WEBUI_AUTH` | `true` (the default) | With sign-in off, anyone who reaches the page is the administrator | [Open WebUI env](https://docs.openwebui.com/reference/env-configuration/) |
| `ENABLE_OPENAI_API` | `false` | On by default; an offline box has no OpenAI connection to make | [Open WebUI env](https://docs.openwebui.com/reference/env-configuration/) |
| `OFFLINE_MODE` | `true` | No update checks or model downloads | [Open WebUI env](https://docs.openwebui.com/reference/env-configuration/) |
| `HF_HUB_OFFLINE` | `1` | No contact with Hugging Face | [Open WebUI offline](https://docs.openwebui.com/tutorials/maintenance/offline-mode/) |
| `ENABLE_VERSION_UPDATE_CHECK` | `false` | No version check | [Open WebUI env](https://docs.openwebui.com/reference/env-configuration/) |
| `RAG_EMBEDDING_MODEL_AUTO_UPDATE`, `RAG_RERANKING_MODEL_AUTO_UPDATE`, `WHISPER_MODEL_AUTO_UPDATE` | `false` | No model update checks at start | [Open WebUI offline](https://docs.openwebui.com/tutorials/maintenance/offline-mode/) |
| `ENABLE_COMMUNITY_SHARING` | `false` | On by default (the documentation calls it community sharing); an offline box has no use for it | [Open WebUI hardening](https://docs.openwebui.com/getting-started/advanced-topics/hardening/) |
| `ANONYMIZED_TELEMETRY`, `DO_NOT_TRACK`, `SCARF_NO_ANALYTICS` | `false`, `true`, `true` | Set in the official image; keep them outside Docker too | [Open WebUI Dockerfile](https://github.com/open-webui/open-webui/blob/main/Dockerfile) |
| `ENABLE_SIGNUP` | `false` | Set it after you create the administrator account (section 6). An explicit `true` fails the check | [Open WebUI env](https://docs.openwebui.com/reference/env-configuration/) |

Each program reads true and false in its own way. Open WebUI accepts only `true` and `false`; `1`, `yes` and `on` count as false there. llama.cpp accepts `1`, `true`, `on`, `enabled` and `0`, `false`, `off`, `disabled`. Ollama accepts `1`, `t`, `true` and `0`, `f`, `false`. `check` reports a value the program does not understand.

Where to put them:

- **Windows:** Ollama reads user environment variables. Quit Ollama from the tray, set the variables in "Edit environment variables for your account", then start Ollama again ([Ollama FAQ](https://docs.ollama.com/faq)).
- **Linux (systemd):** `sudo systemctl edit ollama.service`, add `Environment="OLLAMA_NO_CLOUD=1"` under `[Service]`, then `sudo systemctl daemon-reload` and `sudo systemctl restart ollama` ([Ollama FAQ](https://docs.ollama.com/faq)).
- **Docker:** the `environment:` block in `templates/compose.yaml` already has them.
- **Open WebUI:** it saves settings in its database, and those win over these variables after the first start. Check the same switches in Admin Settings.

Ollama on macOS and Windows downloads its own updates when online. That stops when the box is offline; we found no documented switch for it.

## 6. Choose who can reach the box

- **Family, one computer:** everything on 127.0.0.1. Nobody else on the network can reach it.
- **Office:** only the chat page on the box's network address. Ollama stays on 127.0.0.1. Never use `0.0.0.0`: it means every network card, including Wi-Fi you did not think of. Docker's published ports also skip firewalls such as ufw ([Docker: packet filtering](https://docs.docker.com/engine/network/packet-filtering-firewalls/)).

Open the chat page to the office in this order, so nobody else can create the first account (it becomes the administrator):

1. Start with `BIND_IP` unset (127.0.0.1): `docker compose -f templates/compose.yaml --profile webui up -d`.
2. Open `http://127.0.0.1:3000` on the box and create the administrator account.
3. Set `ENABLE_SIGNUP=false` and restart: `ENABLE_SIGNUP=false docker compose -f templates/compose.yaml --profile webui up -d`. The administrator adds the other accounts.
4. Only now set the LAN address: `BIND_IP=192.168.1.20 ENABLE_SIGNUP=false docker compose -f templates/compose.yaml --profile webui up -d`. Put both values in a `.env` file next to `compose.yaml` so a restart keeps them.

llama-server and LM Studio have no password either unless you set one: start llama-server with `--api-key` (or `LLAMA_API_KEY`), and turn on "Require Authentication" in LM Studio's server settings, before you put them on a LAN address. `check` warns when they are reachable from the network.

Open WebUI's licence: from version 0.6.6 you may not remove its branding unless you have 50 users or fewer in any 30 days, or an enterprise licence ([Open WebUI licence](https://docs.openwebui.com/license)). A small office normally fits. LibreChat (MIT) and AnythingLLM (MIT, telemetry off with `DISABLE_TELEMETRY=true`) are alternatives that this guide does not cover.

## 7. Record and check model hashes

```bash
offline-ai-box hash ~/.ollama/models --out ~/.ollama/models.sha256
offline-ai-box verify ~/.ollama/models.sha256
```

The list is in `sha256sum` format with paths relative to the list file, so it also works with `sha256sum -c` on Linux and travels with a USB copy of the models. Put the list in the models folder or the folder above it. Ollama names its layer files `sha256-<hash>`; `hash` checks that each name matches the content. Files whose names look like keys or passwords are skipped and never read; tokenizer files such as `special_tokens_map.json` are hashed. A folder link you name yourself is followed; links inside it are skipped. Zero files is an error, not an empty list.

`verify` reads only files inside the list's own folder. It refuses absolute paths, `..`, links or junctions on the way, and names that look like keys, so a list from someone else cannot make it read other files.

Run `hash` as the user who owns the models, not with `sudo`. If the files belong to another user (for example `ollama` on Linux), give your user read access instead.

## 8. Check the box

```bash
offline-ai-box check --interface 192.168.1.20
docker compose -f templates/compose.yaml exec -T open-webui env | offline-ai-box check --settings-file - --container --tools open-webui --no-listeners
systemctl show ollama -p Environment | offline-ai-box check --settings-file - --tools ollama --no-listeners
```

Check the settings the programs really run with, not a template: pipe `env` from inside the container, or `systemctl show` for a Linux service. `--container` accepts `0.0.0.0` inside a container, because there only the published port decides who can reach it, and the socket check covers that. Only the names in section 5 are kept from the input; everything else, secrets included, is dropped at once.

`check` reads the listening sockets with the system's own tool, always by its full path, never from the current folder or `PATH`: `%SystemRoot%\System32\netstat.exe -ano` on Windows, `/usr/sbin/ss -ltnp` (or `/usr/bin/ss`) on Linux, `/usr/sbin/netstat -an -p tcp` on macOS, which shows every user's sockets; `lsof` adds program names where it can. It checks TCP; add `--udp` for UDP too. It also reads the settings and the installed Ollama models. It fails on:

- anything listening on every network card or on an address you did not choose;
- an Ollama "cloud" model (names ending in `cloud`);
- a setting from section 5 that is missing or wrong;
- Docker Engine older than 28.0.0.

A port that Docker publishes shows as a `docker-proxy` socket. `check` asks Docker (`docker ps`, by its full path, with a 10-second limit) which container and image it belongs to. A known AI image (Ollama, llama.cpp, vLLM, LocalAI and others) on the network gets the same no-password warning as the program itself. When Docker cannot be asked (not installed, no permission), a `docker-proxy` socket is a warning to check by hand, never a silent OK. Ports 11434, 9931, 8080, 3000, 8000 and 1234 count as AI ports whatever program holds them.

It warns when Ollama, llama-server, LM Studio or a server on port 8000 is reachable on the network without a password, when a proxy is set, and when Docker runs but no `docker-proxy` socket is seen. `--only-ai` hides only sockets of known, non-AI programs and containers with a known non-AI image; container ports it cannot identify and programs it cannot name stay in, because the chat page can be on any port.

What it cannot see: the check reads sockets, not firewall rules. Docker can publish a port with firewall rules only (`"userland-proxy": false`), and then no socket shows it. Read the PORTS column of `docker ps` too. On Linux, run the check with `sudo` so `ss` can name other users' programs.

Output it cannot read is never taken as "nothing listens": the exit code is 3, and rows it could not read are counted. Exit codes: 0 all good, 1 problems, 2 usage error, 3 could not check. When both 1 and 3 apply, 1 is returned.

## 9. Import an Arabic-first GGUF model

While online, download the GGUF file from the model's Hugging Face page. Then, offline:

```text
FROM ./fanar-1-9b-instruct.Q4_K_M.gguf
```

Save that line as `Modelfile` next to the file and run `ollama create fanar -f Modelfile` ([Ollama: import](https://docs.ollama.com/import), [Modelfile](https://docs.ollama.com/modelfile)). Some models need a chat template line too; check the model card.

## 10. The family profile

`ollama create family -f templates/Modelfile.family` builds a model with a short bilingual set of rules: simple language, homework help by explaining, no violent or adult content, no requests for personal details. It is not a filter. Keep the computer in a shared room and talk with children about what the model can get wrong.

## 11. Models on a USB drive

Set `OLLAMA_MODELS` to a folder on the drive (on Linux the `ollama` user needs read and write access), copy the models folder there, and keep `models.sha256` next to it. Run `offline-ai-box verify` after every copy.

## 12. Not verified

- The table sizes are estimates, not measurements on real machines. The layer and head counts of `gemma3:12b`, `llama3.2:3b`, `command-r7b-arabic` and `aya-expanse:8b` come from their commonly published figures, because their `config.json` needs a sign-in.
- The Docker images were not pulled on the machine where this guide was written. The continuous-integration job on GitHub runs `docker compose config` on `templates/compose.yaml` (with 127.0.0.1, a LAN `BIND_IP` and IPv6 `[::]`), starts the real Ollama container on 127.0.0.1 with no model, checks the container's own environment and sockets with `offline-ai-box check`, publishes a second one on the runner's LAN address and checks that it gets a no-password warning when that address is chosen and fails when it is not, publishes a third one on 0.0.0.0 and checks that it fails, and hashes a test folder without `sudo`. Open WebUI is not started there.
- On macOS, CI reads a real listener on 127.0.0.1 with `netstat`; a socket on every interface was tested only with made-up `netstat` and `lsof` samples.
- Open WebUI's first-account and `ENABLE_SIGNUP` behaviour is from its documentation; it was not run.
- No model was downloaded or run for this guide.
