import { tool } from "ai";
import { z } from "zod";
import { SKILLS, SKILL_NAMES } from "../../deploy/skills";

export function createLoadSkillTool() {
  return tool({
    description:
      "Load a deployment skill: current commands, templates and pitfalls for one platform or task. Load the matching one before writing config or running its CLI, since your own knowledge of these tools may be out of date.",
    inputSchema: z.object({ name: z.enum(SKILL_NAMES) }),
    execute: async ({ name }) => ({ name, instructions: SKILLS[name].instructions }),
  });
};
