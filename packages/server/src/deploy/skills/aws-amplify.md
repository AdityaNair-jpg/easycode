# AWS Amplify

Checked against the AWS docs in December 2026. Two products share this name:

- **New Amplify**, relaunched in November 2026: `aws amplifygen3`. Use this for new projects. Needs AWS CLI 2.43.0 or later.
- Older Amplify Hosting: `aws amplify`, Next.js 12 to 15. Leave existing apps where they are. `npm create amplify` and `npx ampx` belong to the older generation too.

## Fit

- Next.js 15.5.15 or later (16.2 or later is better), Nuxt, Astro, SvelteKit.
- Requests stop at 60 s, with 2 GB of memory and 6 MB bodies. No WebSockets or background work.
- Regions: us-east-1, us-east-2, us-west-2, ap-south-1, ap-southeast-2, ap-northeast-1, eu-west-1, eu-west-2, eu-north-1.
- Basic costs $0 and pauses the app when an allowance runs out. Pro is $20 a month with no charge per seat, and is needed for a VPC or custom environments.

## Steps

```bash
aws --version                               # older than 2.43.0: ask the user to update it
aws amplifygen3 local init                  # writes amplify.jsonc, creates nothing in AWS
aws amplifygen3 deploy --app APP --yes --allow-install --output json     # preview
aws amplifygen3 deploy --app APP --env production --yes --output json    # production
```

`deploy` waits, and its exit code is the deployment's. `--allow-install` adds the framework's adapter to package.json, so mention it and commit that change.

Then run monitorDeployment with service `http` on the URL it prints.

## When it goes wrong

- Build and deploy logs: `aws amplifygen3 logs get --app APP --log-type deployment`
- Runtime logs: `aws amplifygen3 logs get --app APP --env production --since 1h`
- Roll back: `aws amplifygen3 rollback --app APP --env production`. Takes seconds and doesn't rebuild.
- **Never pass `--allow-destroy`** unless the user asks to delete the backend. It removes the database and its users in every environment.
