/// <reference path="./markdown.d.ts" />
import vercel from "./vercel.md" with { type: "text" };

type Skill = { summary: string; instructions: string };

export const SKILLS = {
  "vercel": { summary: "Deploy to Vercel: link, variables, preview, production, rollback", instructions: vercel },
} satisfies Record<string, Skill>;

export type SkillName = keyof typeof SKILLS;

export const SKILL_NAMES = Object.keys(SKILLS) as [SkillName, ...SkillName[]];
