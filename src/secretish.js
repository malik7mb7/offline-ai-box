// One rule for file names that may hold secrets. Such files are never read or hashed.
// "token" alone is too broad: model folders hold special_tokens_map.json and added_tokens.json,
// which must be hashed. So only token files that look like access tokens are matched.

const SECRET_WORDS = /(^|[._-])(secret|secrets|credential|credentials|password|passwd)([._-]|$)/i;
const TOKEN_FILES = /^\.?tokens?(\.(txt|json|env))?$|(^|[._-])(api|access|auth|bearer|refresh|hf|github|gh|oauth|session|bot)[._-]?tokens?([._-]|$)/i;
const KEY_FILES = /^\.env(\..*)?$|\.(pem|key|p12|pfx)$|^id_(rsa|dsa|ecdsa|ed25519)(\.|$)/i;

export function looksSecret(fileName) {
  const n = String(fileName);
  return KEY_FILES.test(n) || SECRET_WORDS.test(n) || TOKEN_FILES.test(n);
}
