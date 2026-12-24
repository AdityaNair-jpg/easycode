import { realpathSync } from "node:fs";
import { posix, win32 } from "node:path";

const TEMPLATE_SUFFIX = /\.(example|sample|template|dist)$/i;

const SECRET_NAMES = [
  /^\.env(\..+)?$/i,
  /\.env$/i,
  /\.tfstate(\..+)?$/i,
  /\.(pem|key|p12|pfx|jks|keystore)$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)$/i,
  /^(credentials|\.netrc|\.pypirc)$/i,
  /^(credentials|service[-_]?account.*|.*[-_]credentials)\.json$/i,
];

function fileName(path: string): string {
  return posix.basename(win32.basename(path));
};

// To Windows, `.env.` and `.env::$DATA` are both .env
function windowsName(name: string): string {
  return name.replace(/:.*$/, "").replace(/[. ]+$/, "");
};

// Files whose contents should never reach the model provider or a commit
export function isSecretFile(path: string): boolean {
  const name = fileName(path);
  if (TEMPLATE_SUFFIX.test(name)) return false;
  // `vercel pull` stores the project's environment variables in .vercel
  if (/(^|[\\/])\.vercel[\\/]/.test(path)) return true;
  return SECRET_NAMES.some((pattern) => pattern.test(name) || pattern.test(windowsName(name)));
};

// Also follows links and Windows' short names, such as ENV~1 for .env
export function leadsToSecretFile(path: string): boolean {
  if (isSecretFile(path)) return true;
  try {
    return isSecretFile(realpathSync.native(path));
  } catch {
    return false;
  }
};

// Fine for the agent to work with, but they often carry secrets, so they
// stay out of commits
export function isUncommittableFile(path: string): boolean {
  const name = fileName(path);
  if (TEMPLATE_SUFFIX.test(name)) return false;
  return isSecretFile(path) || /\.tfvars(\.json)?$/i.test(name) || /(^|\.)tfplan$/i.test(name);
};

const SECRET_CONTENT: { label: string; pattern: RegExp }[] = [
  { label: "an AWS access key", pattern: /\b(AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { label: "a private key", pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { label: "a GitHub token", pattern: /\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})/ },
  { label: "a live Stripe key", pattern: /\b[sr]k_live_[A-Za-z0-9]{16,}/ },
  { label: "a Slack token", pattern: /\bxox[abeoprs]-[A-Za-z0-9-]{10,}/ },
  { label: "a Google API key", pattern: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { label: "an OpenAI or Anthropic key", pattern: /\bsk-(proj-|ant-)?[A-Za-z0-9_-]{32,}/ },
  { label: "a database URL with a password", pattern: /\b(postgres(ql)?|mysql|mongodb(\+srv)?|rediss?):\/\/[^\s:/@"'`]*:[^\s@"'`${}<>*]{4,}@(?!(localhost|127\.0\.0\.1|host|db|postgres|mysql|mongo|redis)([:\/\s"'`]|$))/i },
];

const URL_PASSWORD = /(\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@"'`]*:)[^\s/@"'`]+(?=@)/gi;

// For text on its way to the model, such as the output of a command
export function hideSecrets(text: string): string {
  return SECRET_CONTENT.reduce(
    (hidden, { label, pattern }) => hidden.replace(new RegExp(pattern, `${pattern.flags}g`), `[hidden: ${label}]`),
    text.replace(URL_PASSWORD, "$1[hidden]"),
  );
};

export function findSecretInContent(content: string): string | null {
  return SECRET_CONTENT.find(({ pattern }) => pattern.test(content))?.label ?? null;
};
