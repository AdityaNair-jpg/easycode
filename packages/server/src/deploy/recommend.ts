import type { AppKind, AppNeeds, DetectedApp } from "./detect-apps";

export type PlatformId =
  | "vercel"
  | "aws-static"
  | "aws-amplify"
  | "aws-lambda"
  | "aws-ecs"
  | "aws-server";

export type Recommendation = {
  platform: PlatformId;
  fit: "great" | "workable" | "poor";
  idleCost: string;
  why: string[];
  watchOut: string[];
};

type Platform = {
  name: string;
  // Rough us-east-1 cost with almost no traffic, checked 2026-12-24
  idleCost: string;
};

export const PLATFORMS: Record<PlatformId, Platform> = {
  "vercel": { name: "Vercel", idleCost: "$0 on Hobby (personal, non-commercial use only), $20/month on Pro" },
  "aws-static": { name: "AWS S3 + CloudFront", idleCost: "about $0" },
  "aws-amplify": { name: "AWS Amplify", idleCost: "$0 on Basic, $20/month on Pro" },
  "aws-lambda": { name: "AWS Lambda", idleCost: "about $0" },
  "aws-ecs": { name: "AWS ECS on Fargate", idleCost: "about $36/month and up behind a load balancer, about $13/month for a worker without one" },
  "aws-server": { name: "One AWS server (Lightsail or EC2)", idleCost: "about $5-10/month" },
};

type Score = { points: number; why: string[]; watchOut: string[] };
type Rule = (app: DetectedApp) => Score | null;

const GREAT = 75;
const WORKABLE = 40;

const AMPLIFY_FRAMEWORKS = ["Next.js", "Nuxt", "Astro", "SvelteKit"];
const VERCEL_STABLE_RUNTIMES = ["Node.js", "Python", "none"];
// Its Ruby and Rust runtimes only take single handlers, not a whole server
const VERCEL_BETA_RUNTIMES = ["Bun", "Go"];

function answersRequests(kind: AppKind): boolean {
  return kind === "web-app" || kind === "server";
};

// Each need an app has that a platform handles badly
function applyNeeds(
  score: Score,
  needs: AppNeeds,
  penalties: Partial<Record<keyof AppNeeds, [points: number, note: string]>>,
) {
  for (const [need, penalty] of Object.entries(penalties)) {
    const evidence = needs[need as keyof AppNeeds];
    if (!evidence) continue;
    score.points -= penalty[0];
    score.watchOut.push(`${penalty[1]} (it ${evidence})`);
  }
};

const RULES: Record<PlatformId, Rule> = {
  "vercel": (app) => {
    const score: Score = { points: 0, why: [], watchOut: [] };

    if (app.kind === "static-site") {
      score.points = 90;
      score.why.push("Static files need no setup, and every branch gets a preview URL");
      return score;
    }
    if (app.kind === "worker") {
      return {
        points: 45,
        why: ["Daemons run an always-on process from a Dockerfile"],
        watchOut: ["Daemons are in beta, run in production only, and use up the Hobby allowance in about 9 days"],
      };
    }
    if (!answersRequests(app.kind)) return null;

    score.points = app.kind === "web-app" ? 95 : 78;
    score.why.push(
      app.kind === "web-app"
        ? `${app.framework} is detected and built without configuration, with a preview URL per branch`
        : `Runs ${app.framework} as functions that scale to zero`,
    );

    if (VERCEL_BETA_RUNTIMES.includes(app.runtime)) {
      score.points -= app.kind === "web-app" ? 5 : 12;
      score.watchOut.push(`The ${app.runtime} runtime is in beta on Vercel`);
    } else if (!VERCEL_STABLE_RUNTIMES.includes(app.runtime)) {
      score.points -= 25;
      score.watchOut.push(`${app.runtime} has to run from a Dockerfile, and Vercel's container runtime is in beta`);
    }
    applyNeeds(score, app.needs, {
      localDisk: [50, "Files written on Vercel don't persist, so this data has to move to a hosted database or Blob storage"],
      backgroundWork: [25, "Background work needs Daemons, which are in beta, or a separate worker"],
      websockets: [25, "WebSocket connections close when the function reaches its time limit (5 minutes on Hobby, 13 on Pro), so clients must reconnect and shared state must live in a store like Redis"],
      childProcesses: [20, "Other programs must be part of the function bundle and finish within its time limit"],
      heavyRuntime: ["Node.js", "Bun", "Python"].includes(app.runtime)
        ? [12, "Large dependencies rely on the 5 GB bundle limit, which is in beta (250 MB otherwise, 500 MB for Python), and memory stops at 4 GB"]
        : [25, "Large dependencies can pass the 250 MB bundle limit, and memory stops at 4 GB"],
      longResponses: [3, "Responses stop at 5 minutes on Hobby and 13 on Pro"],
    });
    return score;
  },

  "aws-static": (app) => {
    if (app.kind !== "static-site") return null;
    return {
      points: 80,
      why: ["A private bucket behind a CDN costs almost nothing and stays in your AWS account"],
      watchOut: ["No preview URLs unless you build them, and the first CloudFront rollout can take several minutes"],
    };
  },

  "aws-amplify": (app) => {
    if (app.kind !== "web-app" && app.kind !== "static-site") return null;
    if (!AMPLIFY_FRAMEWORKS.includes(app.framework)) return null;

    const score: Score = {
      points: app.kind === "web-app" ? 78 : 65,
      why: [`Closest AWS match to Vercel for ${app.framework}, with previews and fast rollback`],
      watchOut: ["Relaunched in November 2026, so it is new, and requests stop at 60 seconds"],
    };
    if (app.framework === "Next.js") score.watchOut.push("Needs Next.js 15.5.15 or later");
    applyNeeds(score, app.needs, {
      localDisk: [50, "Local files don't persist"],
      backgroundWork: [30, "Background work needs a separate service"],
      websockets: [40, "WebSockets need a separate service"],
      childProcesses: [20, "Other programs must be part of the function package"],
      heavyRuntime: [30, "Functions stop at 2 GB of memory and a 512 MB package"],
      longResponses: [15, "AI responses can pass the 60 second limit"],
    });
    return score;
  },

  "aws-lambda": (app) => {
    if (!answersRequests(app.kind)) return null;

    const isNode = app.runtime === "Node.js";
    const score: Score = {
      points: app.kind === "web-app" ? 55 : 76,
      why: [
        isNode
          ? "Lambda Web Functions run a normal Node HTTP server and scale to zero"
          : "A container image on Lambda scales to zero",
      ],
      watchOut: [
        isNode
          ? "Web Functions launched in October 2026 in five regions and run on Arm only"
          : "Needs a Dockerfile with the Lambda Web Adapter, and has cold starts",
      ],
    };
    if (!isNode) score.points -= 8;
    applyNeeds(score, app.needs, {
      websockets: [60, "Lambda can't hold WebSocket connections open for an ordinary server"],
      localDisk: [50, "Local files don't persist"],
      backgroundWork: [45, "Nothing runs between requests, so background work needs a separate service"],
      childProcesses: [15, "Other programs must be part of the package"],
      heavyRuntime: [10, "Large dependencies need the container route and slow down cold starts"],
      longResponses: [5, "Requests stop after 30 seconds unless the timeout is raised, to 15 minutes at most"],
    });
    return score;
  },

  "aws-ecs": (app) => {
    if (app.kind === "worker") {
      const score: Score = {
        points: 85,
        why: ["Keeps a process running all the time and restarts it when it fails"],
        watchOut: [],
      };
      applyNeeds(score, app.needs, { localDisk: [45, "A container's disk is lost on every deploy"] });
      if (!app.hasDockerfile) score.watchOut.push("Needs a Dockerfile first");
      return score;
    }
    if (!answersRequests(app.kind)) return null;

    const score: Score = {
      points: app.kind === "web-app" ? 55 : 68,
      why: ["Runs any container without time limits, and Express Mode sets up HTTPS, scaling and rollback"],
      watchOut: ["Billed around the clock, even with no traffic"],
    };
    const wanted = (["websockets", "backgroundWork", "childProcesses", "heavyRuntime"] as const).filter(
      (need) => app.needs[need],
    );
    if (wanted.length > 0) {
      score.points += 15;
      score.why.push(`Suits an always-on process: it ${wanted.map((need) => app.needs[need]).join(", and ")}`);
    }
    applyNeeds(score, app.needs, {
      localDisk: [45, "A container's disk is lost on every deploy, so this data has to move to a database or shared storage"],
    });
    if (app.hasDockerfile) score.points += 5;
    else score.watchOut.push("Needs a Dockerfile first");
    return score;
  },

  "aws-server": (app) => {
    if (!answersRequests(app.kind) && app.kind !== "worker") return null;
    const score: Score = {
      points: 42,
      why: ["Cheapest way to keep one process always on"],
      watchOut: ["You look after updates, backups and restarts, and one failure takes it down"],
    };
    if (app.needs.localDisk) {
      score.points = 78;
      score.why.unshift(`Its disk persists, which this app relies on: it ${app.needs.localDisk}`);
    }
    return score;
  },
};

// Best first. Empty for things that aren't hosted, such as libraries.
export function recommendPlatforms(app: DetectedApp): Recommendation[] {
  return (Object.keys(RULES) as PlatformId[])
    .flatMap((platform) => {
      const score = RULES[platform](app);
      return score ? [{ platform, ...score }] : [];
    })
    .sort((a, b) => b.points - a.points)
    .map(({ platform, points, why, watchOut }) => ({
      platform,
      fit: points >= GREAT ? "great" : points >= WORKABLE ? "workable" : "poor",
      idleCost: PLATFORMS[platform].idleCost,
      why,
      watchOut,
    }));
};
