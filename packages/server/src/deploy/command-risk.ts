import type { ApprovalRisk } from "@easycode/shared";
import { isSecretFile } from "./secret-files";

// Decides which commands run without asking. Only commands recognised as
// reading or building pass; everything else goes to the user, including
// anything this file doesn't understand. It stops an agent from acting too
// early. It is not a sandbox: a build still runs the project's own code.

export type Assessment =
  | { risk: "safe" }
  | { risk: ApprovalRisk }
  | { risk: "refused"; why: string };

type Segment = { words: string[]; readsPipe: boolean };

const HARMLESS_REDIRECT = /^(2>&1|(?:[12&]?>)\s*\/dev\/null)(?=[\s;|&]|$)/;

// Splits a command line into the simple commands bash would run. Returns null
// for syntax whose effect can't be read off the text: substitutions,
// variables, globs, braces, redirects to files, background jobs.
function parseCommand(command: string): Segment[] | null {
  const segments: Segment[] = [];
  let words: string[] = [];
  let word = "";
  let inWord = false;
  let readsPipe = false;

  const endWord = () => {
    if (inWord) words.push(word);
    word = "";
    inWord = false;
  };
  const endSegment = (nextReadsPipe: boolean) => {
    endWord();
    if (words.length > 0) segments.push({ words, readsPipe });
    words = [];
    readsPipe = nextReadsPipe;
  };

  for (let i = 0; i < command.length; i++) {
    const character = command[i]!;
    const rest = command.slice(i);

    if (character === "'") {
      const end = command.indexOf("'", i + 1);
      if (end === -1) return null;
      word += command.slice(i + 1, end);
      inWord = true;
      i = end;
    } else if (character === '"') {
      const end = command.indexOf('"', i + 1);
      if (end === -1) return null;
      const quoted = command.slice(i + 1, end);
      if (/[$`\\]/.test(quoted)) return null;
      word += quoted;
      inWord = true;
      i = end;
    } else if (!inWord && HARMLESS_REDIRECT.test(rest)) {
      i += rest.match(HARMLESS_REDIRECT)![0].length - 1;
    } else if (character === " " || character === "\t") {
      endWord();
    } else if (character === "\n" || character === ";") {
      endSegment(false);
    } else if (rest.startsWith("&&") || rest.startsWith("||")) {
      endSegment(false);
      i++;
    } else if (character === "|") {
      if (command[i + 1] === "&") return null;
      endSegment(true);
    } else if (character === "~" && inWord && !/[=:]$/.test(word)) {
      // Only means the home folder at the start of a word, unlike in HEAD~1
      word += character;
    } else if (/[$`\\*?[\]{}()<>&#!~\r]/.test(character) || character < " ") {
      return null;
    } else {
      word += character;
      inWord = true;
    }
  }
  endSegment(false);
  return segments;
};

type Rule = {
  // Options before the subcommand: true when they take a value
  globals?: Record<string, boolean>;
  // Subcommands that only read or build, as space-separated words
  allowed?: string[];
  // Options that turn an allowed command into something else
  forbidden?: RegExp;
  check?: (args: string[]) => boolean;
};

const AWS_READS: Record<string, RegExp> = {
  "sts": /^get-caller-identity$/,
  "ecs": /^(list-.+|describe-(services|clusters|tasks|service-deployments|service-revisions|express-gateway-service)|wait)$/,
  "ecr": /^(describe-.+|list-images|wait)$/,
  "elbv2": /^(describe-.+|wait)$/,
  "cloudformation": /^(describe-(stacks|stack-events|stack-resources?|change-set)|list-.+|validate-template|wait)$/,
  "cloudfront": /^(get-(distribution|invalidation)|list-(distributions|invalidations)|wait)$/,
  "s3": /^ls$/,
  "s3api": /^(list-buckets|get-bucket-(location|policy|versioning|encryption)|get-public-access-block|head-bucket)$/,
  "rds": /^(describe-db-(instances|clusters|subnet-groups|engine-versions)|wait)$/,
  "ec2": /^describe-(vpcs|subnets|security-groups|availability-zones|nat-gateways|addresses|regions|internet-gateways|route-tables)$/,
  "logs": /^(tail|describe-log-(groups|streams)|filter-log-events|get-log-events)$/,
  "cloudwatch": /^(describe-alarms|get-metric-(statistics|data)|list-metrics)$/,
  "acm": /^(list-certificates|describe-certificate|wait)$/,
  "route53": /^(list-(hosted-zones|hosted-zones-by-name|resource-record-sets)|get-(hosted-zone|change)|wait)$/,
  "iam": /^(list-(roles|policies|attached-role-policies|role-policies)|get-(role|role-policy|policy|policy-version))$/,
  "budgets": /^describe-budgets?$/,
  "configure": /^(list|list-profiles)$/,
};

const AWS_FORBIDDEN = [
  "--endpoint-url", "--cli-input-json", "--cli-input-yaml", "--debug", "--no-verify-ssl",
  "--ca-bundle", "--cli-auto-prompt", "--generate-cli-skeleton",
];

function isForbiddenAwsOption(arg: string): boolean {
  // Loads a file from this computer and sends it
  if (/fileb?:\/\//.test(arg)) return true;
  // The AWS CLI also accepts the start of an option, such as --endpoint
  const name = arg.split("=", 1)[0]!;
  return name.length > 2 && name.startsWith("--") && AWS_FORBIDDEN.some((option) => option.startsWith(name));
};

// Checking a template means sending it, which is fine unless it isn't one
function withoutTemplate(options: string[]): string[] {
  const value = options.indexOf("--template-body") + 1;
  const path = value > 0 ? options[value]?.match(/^file:\/\/(.+)$/)?.[1] : undefined;
  return path && !isSecretFile(path) ? options.toSpliced(value, 1) : options;
};

// These also return the environment variables of what they describe, so they
// only run unasked with a --query that picks other fields
const AWS_QUERIES: Record<string, { root: RegExp; fields: string[] }> = {
  "ecs describe-tasks": {
    root: /^tasks\[\d*\]\./,
    fields: [
      "taskArn", "lastStatus", "desiredStatus", "healthStatus", "stopCode", "stoppedReason",
      "startedAt", "stoppedAt", "containers", "name", "exitCode", "reason",
    ],
  },
  "ecs describe-express-gateway-service": {
    root: /^service\./,
    fields: ["serviceName", "status", "statusCode", "statusReason", "currentDeployment", "createdAt", "updatedAt"],
  },
  "cloudformation describe-stack-events": {
    root: /^StackEvents\[(\d*|:\d+|\?[^\]]*)\]\./,
    fields: ["Timestamp", "LogicalResourceId", "ResourceType", "ResourceStatus", "ResourceStatusReason"],
  },
};

function leavesOutVariables(operation: string, options: string[]): boolean {
  const rule = Object.hasOwn(AWS_QUERIES, operation) ? AWS_QUERIES[operation] : undefined;
  if (!rule) return true;

  const queries = options.flatMap((option, i) => {
    const [name, ...value] = option.split("=");
    if (name!.length < 3 || !"--query".startsWith(name!)) return [];
    return [value.length > 0 ? value.join("=") : options[i + 1] ?? ""];
  });
  const [query] = queries;
  if (queries.length !== 1 || !query || !rule.root.test(query)) return false;

  const picked = query.replace(rule.root, "").replace(/\w+\s*:/g, "");
  return /^[\w\s.,[\]{}]+$/.test(picked) && (picked.match(/[a-z]\w*/gi) ?? []).every((field) => rule.fields.includes(field));
};

// `git branch -vv -D x` still deletes, so nothing but listing options may
// follow these two
function listsOnly([command, ...args]: string[]): boolean {
  if (command === "branch") {
    return args.every(
      (arg) =>
        /^(--show-current|--list|--all|--remotes|--no-color|-[arv]+)$/.test(arg) ||
        (args.includes("--list") && !arg.startsWith("-")),
    );
  }
  if (command === "remote") {
    return args.every((arg) => arg === "-v") || (args.length === 2 && args[0] === "get-url");
  }
  return true;
};

// Git expands wildcards itself, and a revision can stand in front of the
// path, as in HEAD:.env
function showsNoSecretFile(args: string[]): boolean {
  return !args.some(
    (arg) => !arg.startsWith("-") && (/[*?[]/.test(arg) || isSecretFile(arg.split(":").at(-1)!)),
  );
};

const SCRIPT_NAMES = /^(build|test|lint|typecheck|type-check|check|format|format:check|test:\w+|build:\w+|lint:\w+)$/;

const PACKAGE_MANAGERS = ["npm", "pnpm", "yarn", "bun"];

// What a package manager runs by itself around an install
const INSTALL_SCRIPTS = ["preinstall", "install", "postinstall", "prepublish", "preprepare", "prepare", "postprepare"];

const RULES: Record<string, Rule> = {
  vercel: {
    globals: { "--cwd": true, "--scope": true, "-S": true, "--team": true, "-T": true, "--no-color": false, "--non-interactive": false },
    // Not `env ls`: it shows the start of each value next to its name
    allowed: [
      "whoami", "ls", "list", "inspect", "logs", "project ls", "project list",
      "project inspect", "domains ls", "domains inspect", "teams ls", "target ls",
    ],
    forbidden: /^(--token|-t|--api|-A|--global-config|-Q|--local-config)(=|$)/,
  },
  aws: {
    globals: {
      "--profile": true, "--region": true, "--output": true, "--query": true, "--color": true,
      "--no-cli-pager": false, "--no-paginate": false,
    },
    check: ([service = "", operation = "", ...options]) =>
      (AWS_READS[service]?.test(operation) ?? false) &&
      !(operation === "validate-template" ? withoutTemplate(options) : options).some(isForbiddenAwsOption) &&
      leavesOutVariables(`${service} ${operation}`, options),
  },
  docker: {
    allowed: ["version", "info", "ps", "images", "image ls", "logs", "build", "buildx build", "compose ps", "compose build"],
    // --push and --output can publish, --secret and --ssh hand credentials over
    // `-otype=registry` is --output too, and github.com/x/y is someone's code
    forbidden: /^(--push|--output|--secret|--ssh|--allow|--builder|--cache-to|--build-context|--iidfile|--metadata-file)(=|$)|^-q?o|:\/\/|^git@|^github\.com\//,
  },
  gh: {
    allowed: [
      "auth status", "run list", "run view", "run watch", "workflow list", "workflow view",
      "pr list", "pr view", "pr status", "pr checks", "repo view", "secret list", "release list",
    ],
    forbidden: /^(--show-token|--web)(=|$)|^-[a-zA-Z]*[tw]/,
    // A jq expression can read every environment variable
    check: (args) =>
      !(args.some((arg) => /^(--jq(=|$)|-[a-zA-Z]*q)/.test(arg)) && args.some((arg) => /\benv\b|\$ENV\b/.test(arg))),
  },
  git: {
    allowed: ["status", "log", "diff", "show", "rev-parse", "ls-files", "remote", "branch"],
    // --no-index compares any two files, inside the repository or not
    forbidden: /^(--output|-O|--ext-diff|--textconv|--exec-path|--open-files-in-pager|--no-index)(=|$)/,
    check: (args) => listsOnly(args) && showsNoSecretFile(args),
  },
  cdk: {
    allowed: ["synth", "diff", "ls", "list", "doctor"],
    // The first three take a command to run
    forbidden: /^(--app|--build|--plugin|--output|--role-arn|--proxy)(=|$)|^-[apor]/,
    // Without this option a diff creates a change set in the account
    check: (args) => args[0] !== "diff" || /--method[= ]template\b/.test(args.join(" ")),
  },
  ls: {},
  pwd: {},
  echo: {},
  which: {},
  cd: {},
  node: { check: (args) => args.length === 1 && /^(--version|-v)$/.test(args[0]!) },
  python: { check: (args) => args.length === 1 && /^(--version|-V)$/.test(args[0]!) },
  python3: { check: (args) => args.length === 1 && /^(--version|-V)$/.test(args[0]!) },
  true: {},
  go: { allowed: ["version", "build", "test", "vet"], forbidden: /^--?(exec|toolexec|vettool)(=|$)/ },
  cargo: { allowed: ["build", "test", "check", "clippy"], forbidden: /^--config(=|$)/ },
  tsc: {
    // `tsc @file` prints the file in its errors, and --outFile overwrites any
    check: (args) =>
      args.every(
        (arg, i) =>
          /^(--noEmit|--pretty|--skipLibCheck|--incremental|--project|-p|--build|-b)$/.test(arg) ||
          (/^(--project|-p|--build|-b)$/.test(args[i - 1] ?? "") && !/^[-@]/.test(arg) && !isSecretFile(arg)),
      ),
  },
};

const TERRAFORM: Rule = {
  allowed: [
    "version", "fmt", "validate", "init", "plan", "providers", "graph",
    "workspace list", "workspace show", "state list", "output", "show",
  ],
  // -json and -raw print sensitive values that are otherwise masked
  forbidden: /^--?(json|raw|show-sensitive|migrate-state|force-copy|from-module|plugin-dir|generate-config-out)(=|$)|^--?out(?!=[\w./-]*plan[\w.-]*$)/,
  // So does naming one output
  check: ([command, ...rest]) => command !== "output" || rest.every((arg) => arg.startsWith("-")),
};

// Filters that can only be given the output of the command before them
const PIPE_FILTERS: Record<string, (args: string[]) => boolean> = {
  head: (args) => args.every((arg) => /^(-n|-c|-?\d+|-[nc]\d+)$/.test(arg)),
  tail: (args) => args.every((arg) => /^(-n|-c|-?\d+|-[nc]\d+)$/.test(arg)),
  wc: (args) => args.every((arg) => /^-[lwc]+$/.test(arg)),
  sort: (args) => args.every((arg) => /^-[rnu]+$/.test(arg)),
  uniq: (args) => args.every((arg) => /^-[cdu]+$/.test(arg)),
  grep: (args) => {
    const patterns = args.filter((arg) => !arg.startsWith("-"));
    return patterns.length === 1 && args.every((arg) => !arg.startsWith("-") || /^-[ivEFnco]+$/.test(arg));
  },
};

const SAFE_ASSIGNMENT = /^(AWS_PROFILE|AWS_REGION|AWS_DEFAULT_REGION|AWS_PAGER|NODE_ENV|CI|TF_WORKSPACE|TF_IN_AUTOMATION)=/;

// Drops the options in front of the subcommand. Returns null at one it
// doesn't know, since the word after it could be a value or the subcommand.
function skipGlobals(args: string[], globals: Record<string, boolean>): string[] | null {
  let index = 0;
  while (index < args.length && args[index]!.startsWith("-")) {
    const [name, value] = args[index]!.split("=", 2);
    const takesValue = globals[name!];
    if (takesValue === undefined) return null;
    index += takesValue && value === undefined ? 2 : 1;
  }
  return args.slice(index);
};

function isAllowedByRule(rule: Rule, args: string[]): boolean {
  if (args.length === 1 && /^(--version|--help)$/.test(args[0]!)) return true;
  if (rule.forbidden && args.some((arg) => rule.forbidden!.test(arg))) return false;

  const own = rule.globals ? skipGlobals(args, rule.globals) : args;
  if (!own) return false;
  if (rule.check && !rule.check(own)) return false;
  return !rule.allowed || rule.allowed.some((allowed) => allowed.split(" ").every((part, i) => own[i] === part));
};

function isSafePackageManager(manager: string, args: string[], deployingScripts: ReadonlySet<string>): boolean {
  if (args.length === 1 && /^(--version|-v)$/.test(args[0]!)) return true;

  const [first = "", second = ""] = args;
  if (["install", "ci", "i"].includes(first)) {
    if (!args.includes("--ignore-scripts") && INSTALL_SCRIPTS.some((name) => deployingScripts.has(name))) return false;
    // Only what the project already lists. A named package would add one.
    return args.slice(1).every((arg) => /^--(frozen-lockfile|immutable|production|omit=dev|prod|no-audit|no-fund|ignore-scripts)$/.test(arg));
  }

  if (manager === "pnpm" && first === "--filter" && /^[\w@/.-]+$/.test(second)) {
    return isSafePackageManager(manager, args.slice(2), deployingScripts);
  }

  const script = first === "run" ? second : first;
  const scriptArgs = args.slice(first === "run" ? 2 : 1);
  // `yarn build` and `bun run build` run a script; `bun build` is a bundler
  if (first !== "run" && first !== "test" && manager !== "yarn" && manager !== "pnpm") return false;
  return (
    SCRIPT_NAMES.test(script) &&
    scriptArgs.every((arg) => /^(--workspace=[\w@/.-]+|--workspaces|--if-present|--silent)$/.test(arg)) &&
    !deployingScripts.has(script)
  );
};

function isSafeSegment({ words, readsPipe }: Segment, deployingScripts: ReadonlySet<string>): boolean {
  const start = words.findIndex((word) => !/^\w+=/.test(word));
  if (start === -1 || !words.slice(0, start).every((word) => SAFE_ASSIGNMENT.test(word))) return false;

  const [program = "", ...args] = words.slice(start);
  const filter = Object.hasOwn(PIPE_FILTERS, program) ? PIPE_FILTERS[program] : undefined;
  if (filter) return readsPipe && filter(args);
  // Nothing else here needs input, so being piped into is unexpected
  if (readsPipe) return false;

  // The project's own copy. Plain npx would download a missing one.
  const runsOwnCopy =
    (["npx", "bunx"].includes(program) && args[0] === "--no-install") || (program === "pnpm" && args[0] === "exec");
  if (runsOwnCopy) {
    return ["tsc", "cdk"].includes(args[1] ?? "") && isAllowedByRule(RULES[args[1]!]!, args.slice(2));
  }

  if (PACKAGE_MANAGERS.includes(program)) return isSafePackageManager(program, args, deployingScripts);
  if (program === "terraform" || program === "tofu") {
    const own = args[0]?.startsWith("-chdir=") ? args.slice(1) : args;
    return isAllowedByRule(TERRAFORM, own);
  }
  return Object.hasOwn(RULES, program) && isAllowedByRule(RULES[program]!, args);
};

const DESTRUCTIVE = [
  /\b(terraform|tofu|cdk|sam|sst|pulumi)\b.*\b(destroy|delete|remove|rm|down)\b/,
  /\b(terraform|tofu)\b.*(-destroy\b|-replace\b|\bforce-unlock\b|\bstate\s+(rm|push|mv)\b)/,
  /\baws\b.*\s(delete|terminate|deregister|purge|remove|batch-delete|schedule-key-deletion)\b/,
  /\baws\s.*\bs3\b.*\b(rb|rm|mv)\b/,
  /--(delete|force|force-destroy|allow-destroy|accept-data-loss|hard|purge|overwrite)\b/,
  /\b(vercel|vc)\b.*\b(remove|rm|del|disconnect)\b/,
  /\b(sls|serverless|kubectl|helm|ampx|netlify|wrangler|fly|flyctl|gcloud|az)\b.*\b(delete|destroy|remove|uninstall)\b/,
  /\sdrizzle-kit\s+drop\b|\sfind\s.*\s-delete\b|^find\s.*\s-delete\b/,
  /\bgit\b.*(\bpush\b.*\s-\w*[fd]\b|\breset\b|\bclean\b|\brebase\b|\bbranch\b.*\s-D\b)/,
  /\bgit\b.*(\brestore\b|\bcheckout\b.*\s(--|\.|-f)(\s|$)|\bstash\s+(drop|clear)\b|\bpush\b.*(\s[+:]\S|\s--mirror\b))/,
  /(^|[\s;&|(])(rm|rmdir|shred|truncate|dd|mkfs)(\s|$)/,
  /\bdocker\b.*\s(rm|rmi|prune|down)\b/,
  /\b(drop|truncate)\s+(table|database|schema)\b/i,
  /\b(migrate|db)\s+reset\b/,
  /\bgh\b.*\bdelete\b/,
  /(-X|--request|--method)[=\s]*["']?DELETE\b/i,
];

const COMMITS = /(^|[\s;&|(])git\s+(-\S+\s+(\S+\s+)?)*commit\b/;

// Reads the words when it can, so `git 'commit'` counts and a pull request
// text that mentions git commit doesn't
function commits(command: string, segments: Segment[] | null): boolean {
  if (!segments) return COMMITS.test(command);
  return segments.some(({ words }) => {
    const [program = "", ...args] = words.filter((word) => !/^\w+=/.test(word));
    if (/^(ba|z|da)?sh$/.test(program)) return args.some((arg) => COMMITS.test(arg));
    return program === "git" && COMMITS.test(`git ${args.join(" ")}`);
  });
};

export function assessCommand(
  command: string,
  deployingScripts: ReadonlySet<string> = new Set(),
): Assessment {
  const segments = parseCommand(command);
  if (commits(command, segments)) {
    return { risk: "refused", why: "Use commitChanges to commit, so the commit credits easyCode and leaves out secrets." };
  }

  let leftProject = false;
  const isSafe = (segment: Segment) => {
    const [program = "", target] = segment.words.filter((word) => !/^\w+=/.test(word));
    if (program === "cd") leftProject ||= !target || /^([/~-]|\w:)|(^|\/)\.\.(\/|$)/.test(target);
    // Only the scripts inside the project folder were checked
    if (leftProject && PACKAGE_MANAGERS.includes(program)) return false;
    return isSafeSegment(segment, deployingScripts);
  };
  if (segments?.length && segments.every(isSafe)) {
    return { risk: "safe" };
  }
  // For Vercel, --force only skips the build cache
  const text = command.replace(/(\b(?:vercel|vc)\b[^;&|\n]*?)\s--force\b/g, "$1");
  return { risk: DESTRUCTIVE.some((pattern) => pattern.test(text)) ? "destructive" : "change" };
};
