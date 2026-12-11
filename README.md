# offline-ai-box

A guided, honest setup for a small office or family AI box that runs local models with no internet after setup: sizing, model picks with licence notes, and a local safety check.

> **Status and limits (version 0.1.0).** The tool has not yet been run on a real AI box. No model was downloaded or run while it was built. Docker was not available on the build machine, so the Compose file and the containers are exercised only in GitHub Actions. Docker is looked for in the usual install paths, including `/snap/bin/docker`; Podman is not detected. The CI `docker` job checks that Docker Engine is 28.0.0 or newer and runs `docker compose config` (with 127.0.0.1, a LAN `BIND_IP` and IPv6 `::`). It then starts the real Ollama container on 127.0.0.1 and checks that `check` passes on the container's own settings and on its sockets. A second Ollama container, published by Docker on the runner's LAN address, must get a no-password warning when that address is chosen and fail when it is not. A third, published on 0.0.0.0, must fail. The job also hashes a test folder without `sudo`. Open WebUI is not started in CI. On macOS, CI runs the test suite with a real listener on 127.0.0.1 read by `netstat`; a socket on every interface is tested there only with made-up `netstat` and `lsof` output. The memory figures used for sizing are estimates, not measurements.

## What it is

An "AI box" is one computer that runs local language models with [Ollama](https://docs.ollama.com/faq) or llama.cpp's `llama-server`, and a chat page such as [Open WebUI](https://docs.openwebui.com/). After setup it works with no internet. Chats, models and settings stay on the machine.

offline-ai-box is a zero-dependency Node.js command-line tool and library that helps you set up such a box and check it:

- **`size`** says which model fits the machine's RAM and graphics memory.
- **`models`** lists small models that handle Arabic, with their licences. Non-commercial licences are flagged.
- **`check`** finds TCP sockets that listen beyond the address you chose, settings that leave sign-in off or cloud, update checks or telemetry on, old Docker versions, and Ollama "cloud" models on disk.
- **`config`** prints the settings that turn off cloud models, update checks and telemetry.
- **`hash`** and **`verify`** record and check the SHA-256 hash of every model file.

What `check` can and cannot see: it reads **listening TCP sockets** (UDP only with `--udp`), not firewall rules. A port that Docker publishes with firewall rules only (`"userland-proxy": false`) has no socket, so the check cannot see it. Read the PORTS column of `docker ps` as well.

The repository also has a [setup guide](docs/guide.md) in English and [in Arabic](docs/guide.ar.md), and templates: a Docker Compose file with images pinned by version and digest ([templates/compose.yaml](templates/compose.yaml)), a settings file ([templates/offline-ai-box.env](templates/offline-ai-box.env)) and a family profile for a model ([templates/Modelfile.family](templates/Modelfile.family)).

## Quick start

You need Node.js 22 or newer. The tool is installed from GitHub; it is not published on the npm registry.

```bash
npm install -g github:malik7mb7/offline-ai-box
offline-ai-box size
offline-ai-box check
```

Or run it from a clone, without installing:

```bash
git clone https://github.com/malik7mb7/offline-ai-box.git
cd offline-ai-box
node bin/offline-ai-box.js --help
```

Do this while the machine still has internet, together with the model downloads. The tool itself never needs the network. For Open WebUI with Docker, install Docker Engine 28.0.0 or newer: before 28.0.0, other machines on the same network could reach ports published on 127.0.0.1.

## Usage

```text
offline-ai-box size [--ram GB] [--vram GB] [--use office|home] [--ui open-webui|builtin]
                    [--context N] [--parallel N]
offline-ai-box size --table [--ui open-webui|builtin]
offline-ai-box models
offline-ai-box config [--tools ollama,open-webui,llama.cpp] [--out FILE] [--force]
offline-ai-box check [--interface IP]... [--only-ai] [--udp] [--ignore-port N]...
                     [--tools LIST] [--settings-file FILE|-] [--container]
                     [--models-dir DIR] [--listeners-from FILE [--format F]]
                     [--no-listeners] [--no-settings] [--no-docker] [--strict]
offline-ai-box hash PATH... [--out FILE] [--force]
offline-ai-box verify FILE
```

Every command accepts `--json` for machine-readable output. The examples below were run from a clone with `node bin/offline-ai-box.js`; the output is copied as printed.

### size: which model fits

Without `--ram`, the tool reads this machine's RAM. Here the values are given, so the result is the same on any computer:

```console
$ offline-ai-box size --ram 16
RAM 16 GB. For models: 10.5 GB of RAM.
Use: office. Chat page: Open WebUI. Context 4096 tokens, 1 chat(s) at once.

Pick:  ministral-3:8b (Ministral 3 8B, apache-2.0): needs about 7.1 GB, runs on the CPU
Also:  qwen3:8b (Qwen3 8B, apache-2.0): needs about 6.3 GB, runs on the CPU
Also:  phi4-mini (Phi-4-mini 3.8B, mit): needs about 3.5 GB, runs on the CPU

These are estimates. After loading a model, "ollama ps" shows the real memory use.
```

With a graphics card, give its memory. A model that fits on the card comes first, because it answers much faster:

```console
$ offline-ai-box size --ram 16 --vram 8
RAM 16 GB, GPU memory 8 GB. For models: 10.5 GB of RAM or 8 GB on the GPU.
Use: office. Chat page: Open WebUI. Context 4096 tokens, 1 chat(s) at once.

Pick:  ministral-3:8b (Ministral 3 8B, apache-2.0): needs about 7.1 GB, runs on the GPU
Also:  qwen3:8b (Qwen3 8B, apache-2.0): needs about 6.3 GB, runs on the GPU
Also:  phi4-mini (Phi-4-mini 3.8B, mit): needs about 3.5 GB, runs on the GPU

These are estimates. After loading a model, "ollama ps" shows the real memory use.
```

- The context is the conversation length in tokens. The default, 4096, is Ollama's default on a machine with less than 24 GiB of graphics memory. If you raise it for the server (`OLLAMA_CONTEXT_LENGTH=8192`) or in a Modelfile (`PARAMETER num_ctx 8192`), plan with the same value: `--context 8192`.
- `--use office` (the default) leaves out non-commercial models. `--use home` allows them.
- `--ui builtin` plans for llama-server's own chat page, which needs less memory than Open WebUI.
- `--parallel 3` plans for three people chatting at once.
- `--table` prints the sizing table below.

### models: picks and licences

```console
$ offline-ai-box models
Ollama tag          Size    Licence       Commercial use         Arabic
qwen3:1.7b          1.4 GB  apache-2.0    yes                    publisher blog
phi4-mini           2.5 GB  mit           yes                    on the card
qwen3:4b            2.5 GB  apache-2.0    yes                    publisher blog
ministral-3:3b      3 GB    apache-2.0    yes                    on the card
qwen3:8b            5.2 GB  apache-2.0    yes                    publisher blog
ministral-3:8b      6 GB    apache-2.0    yes                    on the card
gemma3:12b          8.2 GB  gemma         yes, use restrictions  not named
qwen3:14b           9.3 GB  apache-2.0    yes                    publisher blog
ministral-3:14b     9.1 GB  apache-2.0    yes                    on the card
llama3.2:3b         2 GB    llama3.2      with conditions        not supported
command-r7b-arabic  5.1 GB  cc-by-nc-4.0  NO (non-commercial)    on the card
aya-expanse:8b      5.1 GB  cc-by-nc-4.0  NO (non-commercial)    on the card

Arabic-first models with no official Ollama tag (import a GGUF file, see the guide):
  Fanar-1-9B-Instruct (QCRI): QCRI/Fanar-1-9B-Instruct, licence apache-2.0 + Gemma Terms, context 4096. Arabic and English. Built on Gemma 2 9B, so the Gemma Terms of Use also apply to it: pass their use restrictions on.
  Jais 2 8B Chat (Inception): inceptionai/Jais-2-8B-Chat, licence apache-2.0, context 8192. Download asks for your contact details on Hugging Face.
  ALLaM-7B-Instruct-preview (SDAIA): humain-ai/ALLaM-7B-Instruct-preview, licence unverified, context 4096. The card tag says apache-2.0 but its LICENSE file could not be read on 2026-12-11. Check it before office use.

Licence facts were checked on 2026-12-11. They are not legal advice; read the licence before office use.
```

"Arabic" says where the publisher names Arabic: on the model card, only in a blog post, or not at all. The [guide](docs/guide.md#3-model-picks-and-licences) links the source for every row.

### check: what can reach the box

`check` reads three things and reports each finding as `OK`, `WARN` or `FAIL`:

1. **Listening TCP sockets.** Add `--udp` for UDP too. Loopback (127.0.0.1 and ::1) is always allowed; add the box's network address with `--interface`.
2. **Settings.** From what the programs really run with, piped in with `--settings-file -`, or from a file, or from the current environment.
3. **Installed Ollama models.** From the Ollama models folder, or `--models-dir`.

When Docker runs, it also checks the Docker Engine version.

#### Sockets

On a real box the tool reads the sockets itself. It always runs the system tool by its full path, never from `PATH` or the current folder:

| System | Tool |
|---|---|
| Windows | `%SystemRoot%\System32\netstat.exe -ano`, and `tasklist.exe` for program names |
| Linux | `/usr/sbin/ss -ltnp` (or `/usr/bin/ss`); run the check with `sudo` so `ss` can name other users' programs |
| macOS | `/usr/sbin/netstat -an -p tcp`, which shows every user's sockets; `lsof` only adds program names |

The example below uses made-up input from the repository, so it shows the same result on any computer. `--listeners-from` reads saved output instead of the live sockets. The format is detected from the text, or set with `--format`: `netstat` (Windows), `netstat-unix` (Linux `netstat -tlnp` or macOS `netstat -an`), `ss` or `lsof`.

```console
$ offline-ai-box check --listeners-from test/fixtures/netstat-windows.txt --interface 192.168.1.20 --no-settings --models-dir test/fixtures
Listening TCP sockets from netstat (allowed: 127.0.0.1, ::1, 192.168.1.20)
  FAIL  TCP 0.0.0.0:3000 PID 5200: listens on every network card; port 3000 is the Open WebUI, as published in its Docker examples. Bind it to 127.0.0.1 or 192.168.1.20.
  FAIL  TCP 0.0.0.0:135 PID 1100: listens on every network card. Bind it to 127.0.0.1 or 192.168.1.20.
  FAIL  TCP [::]:135 PID 1100: listens on every network card. Bind it to 127.0.0.1 or 192.168.1.20.
  OK    TCP 192.168.1.20:3000 PID 5200: the chosen network address
  OK    TCP [::1]:9931 PID 6000: this machine only
  OK    TCP 127.0.0.1:11434 PID 4120: this machine only

Installed Ollama models (test/fixtures)
  (none)

Result: 3 problem(s), 0 warning(s).
```

The exit code is 1, because three sockets listen on every network card (`0.0.0.0` and `::`). Saved output has no program names, so only the PIDs are shown.

#### Containers and AI ports

A port that Docker publishes shows as a `docker-proxy` socket. On a live check, `check` asks Docker which container owns each one: it runs `docker ps --no-trunc --format '{{json .}}'` by its full path, with a 10-second limit, and matches the host address, port and protocol. The message then names the container, as in `docker-proxy (PID n) for container NAME (IMAGE)`. A known AI image (Ollama, llama.cpp, vLLM, LocalAI, LM Studio, Text Generation Inference and others) on a chosen network address gets the no-password warning, so a Docker-published AI API on the LAN is not passed as OK. Open WebUI and AnythingLLM have their own accounts and stay OK.

When Docker cannot be asked (it is not installed, the user has no permission, or the sockets come from `--listeners-from`), a `docker-proxy` socket on a network address is a warning to check by hand with `docker ps`, never a silent OK.

Ports 11434, 9931, 8080, 3000, 8000 and 1234 count as AI ports, whatever program holds them. Port 8000 is where vLLM and other OpenAI-compatible servers listen.

This example reads a saved `ss` listing (`ss-saved.txt`, made up) with a container port and a program on port 8000, both on the chosen address:

```console
$ cat ss-saved.txt
Netid State  Recv-Q Send-Q Local Address:Port  Peer Address:Port Process
tcp   LISTEN 0      4096       127.0.0.1:11434      0.0.0.0:*     users:(("docker-proxy",pid=990,fd=4))
tcp   LISTEN 0      4096    192.168.1.20:3000       0.0.0.0:*     users:(("docker-proxy",pid=1010,fd=4))
tcp   LISTEN 0      4096    192.168.1.20:8000       0.0.0.0:*     users:(("python3",pid=1200,fd=5))

$ offline-ai-box check --listeners-from ss-saved.txt --interface 192.168.1.20 --no-settings
Listening TCP sockets from ss (allowed: 127.0.0.1, ::1, 192.168.1.20)
  WARN  TCP 192.168.1.20:3000 docker-proxy (PID 1010): a container port whose container could not be identified (Docker could not be asked). Check it with "docker ps": an AI server's API there would have no password.
  WARN  TCP 192.168.1.20:8000 python3 (PID 1200): port 8000 is where vLLM and other OpenAI-compatible servers listen, and they have no password unless an API key was set, so everyone on this network can use it. Keep it on 127.0.0.1 and share only the chat page.
  OK    TCP 127.0.0.1:11434 docker-proxy (PID 990): this machine only

Result: 0 problem(s), 2 warning(s).
```

The exit code is 0, because warnings alone do not fail the check; add `--strict` to make them exit code 1.

A program without a password on a chosen network address gets a warning. Here a made-up macOS sample has LM Studio on 192.168.1.20:

```console
$ offline-ai-box check --listeners-from test/fixtures/netstat-macos.txt --interface 192.168.1.20 --no-settings --only-ai
Listening TCP sockets from netstat-unix (allowed: 127.0.0.1, ::1, 192.168.1.20)
  FAIL  TCP *:3000 unknown program: listens on every network card; port 3000 is the Open WebUI, as published in its Docker examples. Bind it to 127.0.0.1 or 192.168.1.20.
  FAIL  TCP *:11434 unknown program: listens on every network card; port 11434 is the Ollama API, no authentication. Bind it to 127.0.0.1 or 192.168.1.20.
  WARN  TCP 192.168.1.20:1234 unknown program: LM Studio has no password unless "Require Authentication" is on in its server settings, so everyone on this network can use it. Keep it on 127.0.0.1 and share only the chat page.
  OK    TCP [::1]:8080 unknown program: this machine only
  OK    TCP 127.0.0.1:9931 unknown program: this machine only
  OK    1 other socket(s) on this machine only

Result: 2 problem(s), 1 warning(s).
```

Output the tool cannot read is never taken as "nothing listens". Empty, unknown or partly unreadable output gives exit code 3, unless a problem was found in the rest (then the exit code is 1):

```console
$ offline-ai-box check --listeners-from test/fixtures/garbage.txt --no-settings
Listening TCP sockets (allowed: 127.0.0.1, ::1)
  ????  The socket list was not understood: it is not netstat, ss or lsof output.

Result: 0 problem(s), 0 warning(s), some checks could not run.
```

#### Settings

Check the settings the programs really run with, not a template. Pipe them in with `--settings-file -`:

```bash
# Open WebUI in Docker: the environment inside the container
docker compose -f templates/compose.yaml exec -T open-webui env | offline-ai-box check --settings-file - --container --tools open-webui

# Ollama as a Linux service
systemctl show ollama -p Environment | offline-ai-box check --settings-file -
```

`--container` accepts `0.0.0.0` inside a container, because there only the published port decides who can reach it, and the socket check covers that. Only the names this tool knows are kept from the input; every other line, secrets included, is dropped at once.

Each program reads true and false in its own way, and `check` follows each one:

| Program | True | False |
|---|---|---|
| Open WebUI | `true` | `false` |
| llama.cpp | `1`, `true`, `on`, `enabled` | `0`, `false`, `off`, `disabled` |
| Ollama | `1`, `t`, `true` | `0`, `f`, `false` |

A value the program does not understand fails. For example, `OFFLINE_MODE=1` is false for Open WebUI. This example uses a made-up settings file with several mistakes:

```console
$ offline-ai-box check --no-listeners --no-docker --settings-file - --tools ollama,open-webui < test/fixtures/webui-bad.env
Settings (ollama, open-webui; read from standard input)
  FAIL  OLLAMA_HOST=0.0.0.0:11434: every network card. Ollama's API has no password; keep it on this machine. Fix: set OLLAMA_HOST=127.0.0.1:11434.
  FAIL  OLLAMA_NO_CLOUD is not set. Turns off Ollama cloud models and web search. Fix: set OLLAMA_NO_CLOUD=1.
  FAIL  OLLAMA_ORIGINS has a wildcard (*). A wildcard lets any web page in a browser on this machine call the API. Fix: remove it or list exact origins.
  OK    WEBUI_AUTH is not set; the default is true.
  FAIL  OFFLINE_MODE=false. Stops update checks and automatic model downloads. Fix: set OFFLINE_MODE=true.
  OK    HF_HUB_OFFLINE=1.
  FAIL  ENABLE_VERSION_UPDATE_CHECK is not set. No version check against the internet. Fix: set ENABLE_VERSION_UPDATE_CHECK=false.
  FAIL  ENABLE_OPENAI_API is not set. On by default; an offline box has no OpenAI connection to make. Fix: set ENABLE_OPENAI_API=false.
  FAIL  RAG_EMBEDDING_MODEL_AUTO_UPDATE is not set. No check for a newer embedding model at each start. Fix: set RAG_EMBEDDING_MODEL_AUTO_UPDATE=false.
  FAIL  RAG_RERANKING_MODEL_AUTO_UPDATE is not set. No check for a newer reranking model. Fix: set RAG_RERANKING_MODEL_AUTO_UPDATE=false.
  FAIL  WHISPER_MODEL_AUTO_UPDATE is not set. No check for a newer speech model. Fix: set WHISPER_MODEL_AUTO_UPDATE=false.
  FAIL  ENABLE_COMMUNITY_SHARING=true. On by default (the documentation calls it community sharing); an offline box has no use for it. Fix: set ENABLE_COMMUNITY_SHARING=false.
  FAIL  ANONYMIZED_TELEMETRY is not set. Set in the official image; keep it when running outside Docker. Fix: set ANONYMIZED_TELEMETRY=false.
  FAIL  DO_NOT_TRACK is not set. Set in the official image; keep it when running outside Docker. Fix: set DO_NOT_TRACK=true.
  FAIL  SCARF_NO_ANALYTICS is not set. Set in the official image; keep it when running outside Docker. Fix: set SCARF_NO_ANALYTICS=true.
  WARN  ENABLE_SIGNUP is not set. Create the administrator account while the page is on 127.0.0.1, then set this, then open the page to the network. Fix: set ENABLE_SIGNUP=false.
  WARN  Open WebUI keeps settings in its database, and those win over these variables after the first start. Check the same switches in Admin Settings.
  WARN  HTTPS_PROXY set: programs that honour a proxy could send requests through it. An offline box should not need one.

Result: 13 problem(s), 3 warning(s).
```

The file also holds a made-up `WEBUI_SECRET_KEY` and a proxy address. Neither value is printed.

#### What check fails on, and what it warns about

It fails on:

- a socket on every network card, or on an address you did not choose;
- `WEBUI_AUTH=false`, because then anyone who reaches the page is the administrator;
- an explicit `ENABLE_SIGNUP=true`, or `ENABLE_OPENAI_API` not set to `false`;
- an `OLLAMA_ORIGINS` wildcard, except `chrome-extension://*`, `moz-extension://*` and `safari-web-extension://*`;
- any other setting from `config` that is missing or has a value the program does not understand;
- an Ollama cloud model (a name that ends in `cloud`), because its chats run on Ollama's servers;
- Docker Engine older than 28.0.0.

It warns when:

- Ollama, llama-server or LM Studio is reachable on a network address. Ollama has no password at all; llama-server has one only when started with `--api-key` (or `LLAMA_API_KEY`), and LM Studio only with "Require Authentication" on. The tool cannot see those switches, so it always warns;
- a server on port 8000, or a container with a known AI image, is reachable on a network address;
- a `docker-proxy` socket is on a network address and Docker cannot be asked which container owns it;
- Docker runs but no `docker-proxy` socket is seen, because the ports may then be published by firewall rules only (read `docker ps`);
- a proxy is set, or `ENABLE_SIGNUP` is not set yet.

Open the chat page to the office in this order, so nobody else can create the first account (it becomes the administrator): create the administrator on 127.0.0.1, then set `ENABLE_SIGNUP=false`, then set `BIND_IP` to the box's network address. The [guide](docs/guide.md#6-choose-who-can-reach-the-box) gives the commands.

Useful options:

- `--only-ai` hides sockets of known programs that are not AI tools, and containers with a known non-AI image. Container ports it cannot identify and programs it cannot name stay in, because the chat page can be on any port.
- `--ignore-port N` skips a port you have checked yourself.
- `--tools ollama,open-webui,llama.cpp` chooses which settings to check. The default is `ollama`.
- `--no-listeners`, `--no-settings` and `--no-docker` skip a part of the check.
- `--strict` turns warnings into exit code 1.

### config: settings that keep the box quiet

```console
$ offline-ai-box config --tools ollama,open-webui
# offline-ai-box: recommended settings. Each line has a source in docs/guide.md.

# ollama
OLLAMA_HOST=127.0.0.1:11434
OLLAMA_NO_CLOUD=1

# open-webui
WEBUI_AUTH=true
OFFLINE_MODE=true
HF_HUB_OFFLINE=1
ENABLE_VERSION_UPDATE_CHECK=false
ENABLE_OPENAI_API=false
RAG_EMBEDDING_MODEL_AUTO_UPDATE=false
RAG_RERANKING_MODEL_AUTO_UPDATE=false
WHISPER_MODEL_AUTO_UPDATE=false
ENABLE_COMMUNITY_SHARING=false
ANONYMIZED_TELEMETRY=false
DO_NOT_TRACK=true
SCARF_NO_ANALYTICS=true
# After you create the administrator account on 127.0.0.1:
# ENABLE_SIGNUP=false
```

Without `--tools`, the llama.cpp settings (`LLAMA_ARG_HOST=127.0.0.1`, `LLAMA_ARG_OFFLINE=1`) are added. `--out FILE` writes the text to a file and does not replace an existing file unless you add `--force`. The [guide](docs/guide.md#5-turn-off-cloud-updates-and-telemetry) explains each line and where to set it on Windows, Linux and Docker.

### hash and verify: prove the models did not change

Record a hash list once, and check it after every copy or update. This example uses a made-up folder with three small files and a file named like a key:

```console
$ offline-ai-box hash models --out models.sha256
Wrote 3 hash(es) to models.sha256.
Skipped models/id_ed25519: name looks like a secret

$ cat models.sha256
6690339125434a4d944e3ef62d2412b9f02d9c5694e670a918823a1279dfd799  models/blobs/sha256-6690339125434a4d944e3ef62d2412b9f02d9c5694e670a918823a1279dfd799
2e2704918bd4bba934f0e09c878371abfe178c1f8c0b2d4e2e1c4278a98a2f15  models/blobs/tiny.gguf
ca3d163bab055381827226140568f3bef7eaac187cebd76878e0b63e9e442356  models/special_tokens_map.json

$ offline-ai-box verify models.sha256
OK       models/blobs/sha256-6690339125434a4d944e3ef62d2412b9f02d9c5694e670a918823a1279dfd799
OK       models/blobs/tiny.gguf
OK       models/special_tokens_map.json

3 file(s), 0 problem(s).
```

After a line is added to `tiny.gguf`:

```console
$ offline-ai-box verify models.sha256
OK       models/blobs/sha256-6690339125434a4d944e3ef62d2412b9f02d9c5694e670a918823a1279dfd799
CHANGED  models/blobs/tiny.gguf
OK       models/special_tokens_map.json

3 file(s), 1 problem(s).
```

`verify` reads only files inside the list's own folder, so a list from someone else cannot make it read other files:

```console
$ offline-ai-box verify bad.sha256
REFUSED  ../outside.txt (path leaves the list's folder)
REFUSED  /etc/passwd (absolute path)
REFUSED  models/id_ed25519 (name looks like a secret)

3 file(s), 3 problem(s).
```

- The list uses the `sha256sum` format, with paths relative to the list file. It travels with a USB copy of the models, and `sha256sum -c models.sha256` can check it on Linux. Upper-case hex is accepted.
- Put the list in the models folder or the folder above it. A list placed below the files it covers is refused.
- Ollama names its layer files `sha256-<hash>`. `hash` checks that each name matches the content, and prints `FAIL` with exit code 1 when it does not.
- A folder link you name yourself is followed; links inside it are skipped. Files whose names look like keys or passwords are skipped and never read. Tokenizer files such as `special_tokens_map.json` and `added_tokens.json` are hashed.
- Zero files is an error (`Error: No files to hash.`, exit code 1), not an empty list.
- `verify` also refuses links or junctions on the way to a file.
- Run `hash` as the user who owns the models, not with `sudo`. If the files belong to another user (for example `ollama` on Linux), give your user read access instead.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | All good. |
| 1 | Problems found: a `FAIL` in `check` (or a `WARN` with `--strict`), a changed, missing or refused file in `verify`, a hash that does not match an Ollama file name, zero files to hash, or no model that fits in `size`. |
| 2 | Usage error: an unknown option, a missing value, a file that does not exist, an output file that already exists without `--force`, or a hash list placed below the files. |
| 3 | Could not check: the socket list could not be read (the tool did not run, or its output was empty or not understood). |

When both 1 and 3 apply, 1 is returned: a problem found wins over a part that could not be checked, as in [model-license-checker](https://github.com/malik7mb7/model-license-checker). Read the `????` lines too.

## Hardware sizing

Memory decides which model runs. A model needs about its file size, plus room for the conversation (the KV cache), plus a little for the runtime. The tool works out the KV cache for each model from its own layers and key/value heads, as published in the model's `config.json`, for the f16 cache that Ollama uses by default. On top it keeps 4 GB for the operating system and 1.5 GB for Open WebUI, adds 0.5 GB per model for the runtime, and leaves 10% free. The reserves are estimates.

The table is for a computer with no graphics card, office use, Ollama's default 4096-token conversation and one chat at a time:

| RAM | Left for models (Open WebUI) | Pick with Open WebUI | Pick with the built-in chat page |
|---|---|---|---|
| 8 GB | 2.5 GB | `none` — no listed model fits next to Open WebUI | `phi4-mini` |
| 16 GB | 10.5 GB | `ministral-3:8b` | `ministral-3:14b` |
| 32 GB | 26.5 GB | `ministral-3:14b` | `ministral-3:14b` |
| 64 GB | 58.5 GB | `ministral-3:14b` | `ministral-3:14b` |

The same table from the tool:

```console
$ offline-ai-box size --table
RAM     For models  Pick              Needs     Also fits
8 GB    2.5 GB      none              -         -
16 GB   10.5 GB     ministral-3:8b    7.1 GB    qwen3:8b, phi4-mini
32 GB   26.5 GB     ministral-3:14b   10.3 GB   qwen3:14b, ministral-3:8b
64 GB   58.5 GB     ministral-3:14b   10.3 GB   qwen3:14b, ministral-3:8b

CPU only, office use, Open WebUI, 4096-token context, one chat at a time. Estimates: see the guide.

$ offline-ai-box size --table --ui builtin
RAM     For models  Pick              Needs     Also fits
8 GB    4 GB        phi4-mini         3.5 GB    qwen3:4b, qwen3:1.7b
16 GB   12 GB       ministral-3:14b   10.3 GB   qwen3:14b, ministral-3:8b
32 GB   28 GB       ministral-3:14b   10.3 GB   qwen3:14b, ministral-3:8b
64 GB   60 GB       ministral-3:14b   10.3 GB   qwen3:14b, ministral-3:8b

CPU only, office use, built-in chat page, 4096-token context, one chat at a time. Estimates: see the guide.
```

On 8 GB with Open WebUI, even `qwen3:1.7b` needs more than the 2.5 GB left once the 10% margin is added. Use the built-in chat page, or a shorter conversation (`--context 2048`). After you load a model, `ollama ps` shows the real memory use. The list stops at 14B parameters, because larger models are slow on a CPU. Run `offline-ai-box size` on the machine itself for its own numbers.

## Licences of models

The `models` list flags licences that do not allow office use. `command-r7b-arabic` and `aya-expanse:8b` are CC-BY-NC-4.0: non-commercial only. `gemma3:12b` allows commercial use under the Gemma Terms of Use, with use restrictions (the Prohibited Use Policy) that you must pass on to anyone you give the model or a service built on it. `llama3.2:3b` allows commercial use with conditions that you must read. Fanar-1-9B-Instruct is Apache-2.0, but it is built on Gemma 2 9B, so the Gemma Terms apply too. With `--use office`, `size` never picks a non-commercial model.

These notes are a summary with links, not legal advice. Read the licence before you use a model at work. For a full licence report on a model folder, use [model-license-checker](https://github.com/malik7mb7/model-license-checker).

## What the tool never does

- **It never opens a network connection.** No command sends or fetches anything. `check` runs the system's socket tool by its full path, with fixed arguments and no shell, and reads the Ollama models folder from disk.
- **It reads only known names from settings.** Only the settings listed by `config`, `ENABLE_PERSISTENT_CONFIG` and the proxy variables are kept; every other line is dropped at once. Proxy values are never printed.
- **It skips files that look like keys or passwords.** `check --settings-file` refuses such a file, `hash` skips such files without reading them, and `verify` refuses them. One rule covers all three: `.env` and `.env.*` files, SSH keys (`id_rsa`, `id_dsa`, `id_ecdsa`, `id_ed25519`, and their `.pub` files), files ending in `.pem`, `.key`, `.p12` or `.pfx`, and names that contain `secret`, `secrets`, `token`, `tokens`, `credential`, `credentials`, `password` or `passwd` as a separate word.
- It does not install, start or stop anything, and it does not change system or firewall settings. `config --out` and `hash --out` write only the file you name.

## Guides

- [Setting up an offline AI box](docs/guide.md) (English): hardware, models and licences, offline settings, who can reach the box, hashes, importing a GGUF model, the family profile, and models on a USB drive.
- [الدليل بالعربية](docs/guide.ar.md) (formal Arabic): the same guide.

Both guides end with a list of what was not verified.

## Library API

Everything the commands use is exported from `src/index.js`. Install the package from GitHub as in the quick start, then:

```js
import { recommend, parseSettings, auditSettings, parseNetstat, judgeListeners } from "offline-ai-box";

const r = recommend({ ramGb: 16, use: "office" });
console.log(r.pick.model.tag, r.pick.needGb); // ministral-3:8b 7.1

const env = parseSettings("OLLAMA_HOST=0.0.0.0:11434\nOLLAMA_NO_CLOUD=1\n");
for (const f of auditSettings(env, { tools: ["ollama"] })) console.log(f.level, f.key);
// fail OLLAMA_HOST
// ok OLLAMA_NO_CLOUD
// ok OLLAMA_ORIGINS

const sockets = parseNetstat("  TCP    0.0.0.0:3000    0.0.0.0:0    LISTENING    5200");
console.log(judgeListeners(sockets, { allow: ["192.168.1.20"] })[0].level); // fail
```

Other exports include `sizingTable`, `kvCacheGb`, `MODELS`, `collectListeners`, `parseListeners`, `parseSs`, `parseNetstatUnix`, `parseLsof`, `detectDocker`, `recommendedEnv`, `hashPaths`, `writeHashList`, `verifyHashList`, `listInstalledModels` and `main` (the command line, which returns its exit code).

## FAQ

### What does offline-ai-box need to run?

Node.js 22 or newer, on Windows, Linux or macOS. It has no dependencies. `check` uses `netstat.exe` and `tasklist.exe` on Windows, `ss` on Linux, and `netstat` (with `lsof` for names) on macOS. These come with the system. For the Docker setup, you need Docker Engine 28.0.0 or newer.

### Why not LM Studio?

LM Studio is a closed-source app. Its terms make it the company's property, and it has no documented switch that keeps it offline. Ollama and llama-server are MIT-licensed, and their offline settings are documented. `check` still recognises the LM Studio server port and process, and warns when it is reachable on the network without a password.

### Is the family profile a content filter?

No. [templates/Modelfile.family](templates/Modelfile.family) is a short set of instructions to the model, in Arabic and English: simple language, homework help by explaining, no violent or adult content, no requests for personal details. A determined user can talk a model out of instructions. Keep the computer in a shared room, and talk with children about what the model can get wrong.

### Does the box need internet at all?

Only during setup: to install the runtime, pull the models and the Docker images, and to install this tool. After that, disconnect. Upload one test document to Open WebUI while you are still online; the [guide](docs/guide.md#4-set-up-while-you-still-have-internet) explains why.

### Does a clean check mean nobody can reach the box?

No. It means no TCP socket listens beyond the addresses you chose. It does not read firewall rules, and it checks UDP only with `--udp`. Docker can publish a port without a socket; read the PORTS column of `docker ps` too.

## Contributing

Bug reports and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before you start. For security problems, follow [SECURITY.md](SECURITY.md).

## License

MIT. See [LICENSE](LICENSE). The models, Ollama, llama.cpp and Open WebUI have their own licences.

Made by [malik7mb7](https://malik7mb7.com/en/).
