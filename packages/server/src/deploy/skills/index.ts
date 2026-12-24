/// <reference path="./markdown.d.ts" />
import awsStatic from "./aws-static.md" with { type: "text" };
import vercel from "./vercel.md" with { type: "text" };

type Skill = { summary: string; instructions: string };

export const SKILLS = {
  "vercel": { summary: "Deploy to Vercel: link, variables, preview, production, rollback", instructions: vercel },
  "aws-static": { summary: "Static sites on S3 and CloudFront", instructions: awsStatic },
} satisfies Record<string, Skill>;

export type SkillName = keyof typeof SKILLS;

export const SKILL_NAMES = Object.keys(SKILLS) as [SkillName, ...SkillName[]];
