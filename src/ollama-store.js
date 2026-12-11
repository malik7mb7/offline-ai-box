// Read Ollama's model folder from disk (no network): which models are installed, and whether
// any of them is a "cloud" model that runs on someone else's computer.

import { existsSync, readdirSync, readFileSync, lstatSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Ollama names hosted models with a "cloud" tag, like model:120b-cloud. */
export function isCloudModel(name) {
  return /(^|[:-])cloud$/i.test(String(name).trim());
}

/** Where Ollama keeps models: OLLAMA_MODELS, else the documented default for the system. */
export function defaultModelsDir({ env = process.env, platform = process.platform, home = homedir() } = {}) {
  if (env.OLLAMA_MODELS) return env.OLLAMA_MODELS;
  const user = join(home, ".ollama", "models");
  if (platform === "linux" && !existsSync(user) && existsSync("/usr/share/ollama/.ollama/models")) return "/usr/share/ollama/.ollama/models";
  return user;
}

function dirs(p) {
  try {
    return readdirSync(p).filter((n) => lstatSync(join(p, n)).isDirectory());
  } catch {
    return [];
  }
}

/**
 * List installed models from manifests/<registry>/<namespace>/<model>/<tag>.
 * Returns [{ name, registry, cloud, layers: [digest] }]. Missing folder -> [].
 */
export function listInstalledModels(modelsDir) {
  const root = join(modelsDir, "manifests");
  const out = [];
  for (const registry of dirs(root)) {
    for (const ns of dirs(join(root, registry))) {
      for (const model of dirs(join(root, registry, ns))) {
        let tags = [];
        try {
          tags = readdirSync(join(root, registry, ns, model)).filter((t) => lstatSync(join(root, registry, ns, model, t)).isFile());
        } catch {
          /* unreadable */
        }
        for (const tag of tags) {
          const short = registry === "registry.ollama.ai" && ns === "library" ? model : registry === "registry.ollama.ai" ? `${ns}/${model}` : `${registry}/${ns}/${model}`;
          const name = `${short}:${tag}`;
          let layers = [];
          try {
            const m = JSON.parse(readFileSync(join(root, registry, ns, model, tag), "utf8"));
            layers = [m.config, ...(m.layers ?? [])].filter(Boolean).map((l) => String(l.digest ?? ""));
          } catch {
            /* not JSON: still listed */
          }
          out.push({ name, registry, cloud: isCloudModel(name), layers });
        }
      }
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Read ~/.ollama/server.json if present (only the disable_ollama_cloud switch is used). */
export function readServerJson({ home = homedir() } = {}) {
  const p = join(home, ".ollama", "server.json");
  try {
    const j = JSON.parse(readFileSync(p, "utf8"));
    return { disable_ollama_cloud: j?.disable_ollama_cloud === true };
  } catch {
    return null;
  }
}
