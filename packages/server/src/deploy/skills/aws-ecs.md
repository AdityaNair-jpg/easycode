# ECS on Fargate

Checked against the AWS docs in December 2026. For containers that must stay on: WebSockets, background work, long requests, heavy dependencies.

**Tell the user the cost before creating anything.** With no traffic at all, one small task behind a load balancer is about $36 a month (0.25 vCPU, 0.5 GB) and about $63 with 1 vCPU and 2 GB, in two zones. Each further zone adds about $4, and Express Mode uses every default zone unless you give it two subnets. Private subnets add about $33 for each NAT gateway. A worker without a load balancer is about $13.

Don't suggest App Runner (closed to new customers since April 2026) or the Copilot CLI (support ended June 2026).

## Which way

- **Express Mode**: one command makes the service, load balancer, HTTPS address, scaling, logs and rollback. The default for a web server.
- **Terraform**: when the user wants the infrastructure in code or control of the network. Load the `terraform` skill.
- **Worker**: a plain Fargate service with no load balancer. Use Terraform.

## Push the image

Load the `docker` skill if there is no Dockerfile. Tag images with the commit, not `latest`, so a rollback has something to point at.

```bash
aws ecr create-repository --repository-name APP --region REGION
aws ecr get-login-password --region REGION | docker login --username AWS --password-stdin ACCOUNT.dkr.ecr.REGION.amazonaws.com
docker buildx build --platform linux/amd64 -t ACCOUNT.dkr.ecr.REGION.amazonaws.com/APP:COMMIT --push .
```

`--platform` matters: an image built on an Arm Mac won't start on x86 Fargate ("exec format error").

## Express Mode

Two roles are needed once per account. Wait about a minute after creating them:

- `ecsTaskExecutionRole` trusts `ecs-tasks.amazonaws.com`, policy `arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy`
- `ecsInfrastructureRoleForExpressServices` trusts `ecs.amazonaws.com`, policy `arn:aws:iam::aws:policy/service-role/AmazonECSInfrastructureRoleforExpressGatewayServices`

```bash
aws ecs create-express-gateway-service --service-name APP \
  --execution-role-arn arn:aws:iam::ACCOUNT:role/ecsTaskExecutionRole \
  --infrastructure-role-arn arn:aws:iam::ACCOUNT:role/ecsInfrastructureRoleForExpressServices \
  --primary-container '{"image":"IMAGE","containerPort":3000}' \
  --cpu 256 --memory 512 --health-check-path /health \
  --scaling-target '{"minTaskCount":1,"maxTaskCount":2}' --output json
```

- Always pass cpu, memory, port and health path. AWS's own docs disagree on the defaults.
- The address is `https://APP.ecs.REGION.on.aws/`. It needs a default VPC with two public subnets, or your own subnets.
- Update: `aws ecs update-express-gateway-service --service-arn ARN --primary-container '{"image":"NEW_IMAGE","containerPort":3000}'`
- Updates go to 5% of traffic, then everyone, and take at least 6 minutes. They roll back when more than 1% of responses are errors, **counting 404 and 401**, so an app that often answers those can be rolled back while healthy.
- Needs a recent AWS CLI. If the command is unknown, ask the user to update it.

Secrets belong in Secrets Manager or SSM Parameter Store, referenced from the container. Plain environment variables are readable by anyone who can view the task.

## Follow and roll back

- monitorDeployment with service `ecs` and `cluster/service`. `ROLLBACK_SUCCESSFUL` means the new version **failed**. Then `http` on the address.
- Don't rely on `aws ecs wait services-stable`: it gives up after 10 minutes, and it also succeeds after a rollback to the old version.
- Why tasks stop: `aws ecs list-tasks --cluster C --service-name S --desired-status STOPPED`, then `aws ecs describe-tasks --cluster C --tasks ARN --query 'tasks[].[lastStatus,stoppedReason,containers[].[name,exitCode,reason]]'`. Without the query it also prints the containers' variables, so the user is asked first. App logs: `aws logs tail GROUP --since 15m`.
- Undo a rollout in progress: `aws ecs stop-service-deployment --service-deployment-arn ARN --stop-type ROLLBACK`. One that finished: `aws ecs update-service --cluster C --service S --task-definition FAMILY:PREVIOUS`.
- On the very first deployment there is nothing to roll back to, so a failing one just stalls.
- Deleting an Express service also deletes its load balancer and certificate, for good.
