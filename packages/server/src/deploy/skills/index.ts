/// <reference path="./markdown.d.ts" />
import awsAmplify from "./aws-amplify.md" with { type: "text" };
import awsEcs from "./aws-ecs.md" with { type: "text" };
import awsLambda from "./aws-lambda.md" with { type: "text" };
import awsServer from "./aws-server.md" with { type: "text" };
import awsStatic from "./aws-static.md" with { type: "text" };
import docker from "./docker.md" with { type: "text" };
import githubActions from "./github-actions.md" with { type: "text" };
import terraform from "./terraform.md" with { type: "text" };
import terraformEcs from "./terraform-ecs.md" with { type: "text" };
import vercel from "./vercel.md" with { type: "text" };

type Skill = { summary: string; instructions: string };

export const SKILLS = {
  "vercel": { summary: "Deploy to Vercel: link, variables, preview, production, rollback", instructions: vercel },
  "aws-static": { summary: "Static sites on S3 and CloudFront", instructions: awsStatic },
  "aws-amplify": { summary: "Next.js, Nuxt, Astro or SvelteKit on AWS Amplify", instructions: awsAmplify },
  "aws-lambda": { summary: "APIs and servers on Lambda", instructions: awsLambda },
  "aws-ecs": { summary: "Containers on ECS Fargate, workers and WebSockets", instructions: awsEcs },
  "aws-server": { summary: "One Lightsail or EC2 server, for apps that keep files on disk", instructions: awsServer },
  "terraform": { summary: "Write and apply Terraform safely, with a template for a static site", instructions: terraform },
  "terraform-ecs": { summary: "Terraform template for a container service or worker on ECS", instructions: terraformEcs },
  "docker": { summary: "Production Dockerfiles for Node, Bun and Python", instructions: docker },
  "github-actions": { summary: "Deploy on push with GitHub Actions, without stored AWS keys", instructions: githubActions },
} satisfies Record<string, Skill>;

export type SkillName = keyof typeof SKILLS;

export const SKILL_NAMES = Object.keys(SKILLS) as [SkillName, ...SkillName[]];
