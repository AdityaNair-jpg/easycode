# Deploying with GitHub Actions

Checked in December 2026. Set this up after a deployment by hand has worked once.

## Vercel

Prefer Vercel's own Git integration, which needs no workflow. Use Actions only when tests must pass before a deployment. Then stop Vercel from deploying the same push twice, with `{"git": {"deploymentEnabled": false}}` in vercel.json.

The user adds three repository secrets themselves: `VERCEL_TOKEN`, limited to this project, and `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` from `.vercel/project.json`.

```yaml
name: Deploy production to Vercel
on:
  push:
    branches: [main]
permissions:
  contents: read
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment: production
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
      - uses: actions/setup-node@v6
        with:
          node-version: 24 # match the project's Vercel setting
          cache: npm
      - run: npm install --global vercel@latest
      - env:
          VERCEL_TOKEN: ${{ secrets.VERCEL_TOKEN }} # scope the token to this project
          VERCEL_ORG_ID: ${{ secrets.VERCEL_ORG_ID }}
          VERCEL_PROJECT_ID: ${{ secrets.VERCEL_PROJECT_ID }}
        run: |
          vercel pull --yes --environment=production
          vercel build --prod
          vercel deploy --prebuilt --prod
```

## AWS, without stored keys

GitHub proves its identity to AWS with OIDC, so no access key is stored anywhere.

**Find the subject first, don't guess it.** Repositories created, renamed or moved after 15 July 2026 use ids in it (`repo:OWNER@ID/REPO@ID:...`), and the older form then fails with "Not authorized to perform sts:AssumeRoleWithWebIdentity":

```bash
gh api repos/OWNER/REPO/actions/oidc/customization/sub
aws iam list-open-id-connect-providers
```

An account can have only one provider for GitHub, so if the second command lists it, refer to it with a data source. This adds to the `terraform-ecs` template:

```hcl
variable "github_sub" {
  type = string
  # legacy repo:    repo:ORG/REPO:environment:production
  # immutable repo: repo:ORG@ORG_ID/REPO@REPO_ID:environment:production
  # job without an environment: ends in :ref:refs/heads/main
}

resource "aws_iam_openid_connect_provider" "github" {
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

data "aws_iam_policy_document" "gha_trust" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.github.arn]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = [var.github_sub]
    }
  }
}

resource "aws_iam_role" "gha" {
  name               = "${var.name}-gha-deploy"
  assume_role_policy = data.aws_iam_policy_document.gha_trust.json
}

resource "aws_iam_role_policy" "gha" {
  name = "deploy"
  role = aws_iam_role.gha.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["ecr:GetAuthorizationToken", "ecs:RegisterTaskDefinition", "ecs:DescribeTaskDefinition"], Resource = "*" },
      { Effect = "Allow", Action = ["ecr:BatchCheckLayerAvailability", "ecr:BatchGetImage", "ecr:CompleteLayerUpload", "ecr:DescribeImages", "ecr:GetDownloadUrlForLayer", "ecr:InitiateLayerUpload", "ecr:PutImage", "ecr:UploadLayerPart"], Resource = aws_ecr_repository.app.arn },
      { Effect = "Allow", Action = ["ecs:UpdateService", "ecs:DescribeServices"], Resource = "arn:aws:ecs:${var.region}:${data.aws_vpc.default.owner_id}:service/${var.name}/${var.name}" },
      { Effect = "Allow", Action = ["iam:PassRole"], Resource = [aws_iam_role.execution.arn, aws_iam_role.task.arn] }
    ]
  })
}
```

`.github/workflows/deploy.yml`, with the role's ARN in a repository variable called `AWS_DEPLOY_ROLE_ARN`:

```yaml
name: deploy
on:
  push:
    branches: [main]
permissions:
  contents: read
  id-token: write
concurrency:
  group: deploy-production
  cancel-in-progress: false
env:
  AWS_REGION: us-east-1
  APP: my-app # ECR repo, ECS cluster, service and task family all use this name
jobs:
  deploy:
    runs-on: ubuntu-latest # ubuntu-24.04-arm plus --platform linux/arm64 for ARM64
    environment: production
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
      - uses: aws-actions/configure-aws-credentials@v6
        with:
          role-to-assume: ${{ vars.AWS_DEPLOY_ROLE_ARN }}
          aws-region: ${{ env.AWS_REGION }}
          role-session-name: gha-${{ github.run_id }}
      - uses: aws-actions/amazon-ecr-login@v2
        id: ecr
      - name: Build and push
        id: image
        env:
          IMAGE: ${{ steps.ecr.outputs.registry }}/${{ env.APP }}:${{ github.sha }}
        run: |
          if ! aws ecr describe-images --repository-name "$APP" --image-ids imageTag="$GITHUB_SHA" >/dev/null 2>&1; then
            docker buildx build --platform linux/amd64 --provenance=false -t "$IMAGE" --push .
          fi
          echo "image=$IMAGE" >> "$GITHUB_OUTPUT"
      - name: Fetch current task definition
        run: aws ecs describe-task-definition --task-definition "$APP" --query taskDefinition > task-definition.json
      - uses: aws-actions/amazon-ecs-render-task-definition@v1
        id: render
        with:
          task-definition: task-definition.json
          container-name: app
          image: ${{ steps.image.outputs.image }}
      - uses: aws-actions/amazon-ecs-deploy-task-definition@v2
        with:
          task-definition: ${{ steps.render.outputs.task-definition }}
          cluster: ${{ env.APP }}
          service: ${{ env.APP }}
          wait-for-service-stability: true
```

- `environment:` in a job changes the end of the subject from `:ref:refs/heads/main` to `:environment:production`. The trust policy must match the one in use.
- Let one side own the image. If the workflow does, uncomment `ignore_changes` in the ECS service, or the next Terraform run puts the old image back.

## Follow a run

`gh run list --limit 5`, then `gh run watch ID --exit-status`. When it fails: `gh run view ID --log-failed`.
