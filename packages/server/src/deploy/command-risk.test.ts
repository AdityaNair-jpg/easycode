import { describe, expect, test } from "bun:test";
import { assessCommand } from "./command-risk";

const risk = (command: string, scripts: string[] = []) => assessCommand(command, new Set(scripts)).risk;

describe("runs without asking", () => {
  test.each([
    "vercel whoami",
    "vercel --scope my-team ls",
    "vercel inspect https://app-abc.vercel.app --logs",
    "vercel env ls",
    "aws sts get-caller-identity",
    "aws --profile prod --region us-east-1 ecs describe-services --cluster c --services s",
    "AWS_PROFILE=prod aws cloudformation describe-stacks --stack-name site",
    "aws ecs describe-services --cluster c --services s --query 'services[0].{d:deployments[].status}'",
    "aws logs tail /aws/lambda/app --since 10m",
    "terraform fmt -recursive",
    "terraform -chdir=infra plan -out=tfplan",
    "cd infra && terraform init -input=false && terraform validate",
    "npm ci",
    "npm run build",
    "bun install --frozen-lockfile && bun run build",
    "docker build -t app:abc .",
    "git status --short && git log --oneline -5",
    "gh run list --limit 5",
    "vercel logs runtime 2>&1 | tail -n 50",
    "aws ecs list-tasks --cluster c | grep -i running | wc -l",
    'echo "building" && npm run build > /dev/null 2>&1',
  ])("%s", (command) => {
    expect(risk(command)).toBe("safe");
  });
});

