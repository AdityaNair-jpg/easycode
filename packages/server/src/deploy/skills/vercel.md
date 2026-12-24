# Vercel

Checked against Vercel's docs in December 2026, CLI 69. `vercel <command> --help` settles any doubt.

## What to tell the user first

- Hobby is free but only for personal, non-commercial use. Pro is $20 a month with one deploying seat and $20 of usage included. Ask whether the project is commercial.
- **The first deployment of a new project always goes to production**, even without `--prod`. Never call it a preview.
- If the repository is connected to Vercel, pushing to the production branch is itself a production deployment. Then either push or deploy with the CLI, not both.

## Limits that decide the fit

| Topic | Limit |
| --- | --- |
| Request time | 300 s on Hobby, 800 s on Pro |
| Memory | 2 GB on Hobby, 4 GB on Pro |
| Bundle | 250 MB, 500 MB for Python. Up to 5 GB in beta for Node.js, Bun and Python, on by default for new projects |
| Request body, and responses that aren't streamed | 4.5 MB |
| Disk | only `/tmp`, 500 MB, lost between instances. SQLite files don't work |
| WebSockets | supported; they close at the request time limit |
| Always-on workers | Daemons, in beta, production only |
| Schedules | `schedules` in vercel.json (beta): every 15 minutes at most on Hobby. `crons` is the older form: once a day on Hobby, and a more frequent one fails the deployment |

Also in beta, so say so: Bun, Go, Rust, Ruby and Dockerfile runtimes, Services, Daemons, Schedules. The Ruby and Rust runtimes only take single handlers in `api/`. A Rails, Axum or Actix server needs a Dockerfile.

## Steps

1. **Account.** `vercel whoami`. If it fails, ask the user to run `vercel login` themselves. If they belong to several teams, ask which one and pass `--scope TEAM` on every command, because `--yes` never picks a team.
2. **Project.** `vercel link --yes --scope TEAM --project NAME` links an existing project. `vercel project create NAME --scope TEAM` makes a new one to link. Add `.vercel` to .gitignore.
3. **Variables.** Compare `vercel env ls` with the names in the project analysis. The user is asked first, because it also shows the start of each value; never repeat those. For each missing one, ask the user to set it in the dashboard or run `vercel env add NAME production` in their own terminal. Never ask for a secret in chat, and never put one in a command. Changes only reach new deployments.
4. **Check the upload.** `vercel deploy --dry --json` lists the files without deploying. No .env or key files should be in it.
5. **Deploy.** Preview: `vercel deploy --yes --scope TEAM --json`. Production: add `--prod`. To test a production build before it takes the domain: `vercel deploy --prod --skip-domain --yes --json`, then `vercel promote URL --yes`.
6. **Follow it.** monitorDeployment with service `vercel` and the deployment URL, then service `http` on the public URL. Previews usually sit behind a login, so a 401 there isn't a failure; use `vercel curl URL`.

## When it goes wrong

- Build logs: `vercel inspect URL --logs`. Runtime errors: `vercel logs runtime --deployment ID --query 'level:error' --since 1h --json`. It prints what is there and stops; it doesn't stream.
- `BLOCKED`: usually the commit author isn't a member of the Vercel team. The author has to stay the user.
- Exit code 1 with a timeout message doesn't mean the deployment failed. Check its state before deploying again.
- Roll back: `vercel rollback URL --yes`. Afterwards pushes stop going live until someone runs `vercel promote`, so tell the user. Hobby can only go back one deployment. Databases and variables are not rolled back.
- `vercel remove PROJECT` deletes the whole project. Pass a deployment id to remove one deployment.

## Configuration

Most frameworks need no file. Write `vercel.json` only when a default is wrong:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "functions": { "api/**": { "maxDuration": 60 } }
}
```

Top-level `"regions": ["iad1"]` pins the functions to a region, which should be the database's.

In a monorepo, make one Vercel project per app and set each one's root directory. Services (beta) can hold a frontend and a backend in one project:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "services": {
    "web": { "root": "apps/web/" },
    "api": { "root": "apps/api/" }
  },
  "rewrites": [
    { "source": "/api/(.*)", "destination": { "service": "api" } },
    { "source": "/(.*)", "destination": { "service": "web" } }
  ]
}
```

The API then receives the full path, `/api` included. A Dockerfile is ignored when another framework is detected, unless it is named `Dockerfile.vercel`. Its server must listen on `PORT`.
