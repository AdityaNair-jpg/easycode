# Terraform: container service on ECS

Checked against the AWS provider 6 docs in December 2026. Load the `terraform` skill too, for how to apply it, and `aws-ecs` for costs and for following a rollout. This runs in the default VPC and costs about $36 a month with one small task.

For a worker without web traffic, leave out everything about the load balancer: `aws_lb`, the target group, both listeners, the `alb` security group and its rules, `load_balancer` and `health_check_grace_period_seconds` in the service, and the `url` output.

```hcl
terraform {
  required_version = ">= 1.11.0, < 2.0.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = { Project = var.name, ManagedBy = "terraform" }
  }
}

variable "region" {
  type    = string
  default = "us-east-1"
}
variable "name" { # keep <= 28 chars: ALB names are capped at 32
  type = string
}
variable "image_tag" {
  type = string
}
variable "desired_count" { # 0 on the first apply, before any image exists
  type = number
}
variable "container_port" {
  type    = number
  default = 3000
}
variable "health_check_path" {
  type    = string
  default = "/"
}
variable "cpu" {
  type    = number
  default = 256
}
variable "memory" {
  type    = number
  default = 512
}
variable "cpu_architecture" { # must equal the architecture the image was built for
  type    = string
  default = "X86_64"
  validation {
    condition     = contains(["X86_64", "ARM64"], var.cpu_architecture)
    error_message = "cpu_architecture must be X86_64 or ARM64."
  }
}
variable "certificate_arn" { # ACM certificate in var.region; null = HTTP only
  type    = string
  default = null
}
variable "environment" {
  type    = map(string)
  default = {}
}
variable "secrets" { # env name => Secrets Manager / SSM parameter ARN
  type    = map(string)
  default = {}
}

locals {
  https = var.certificate_arn != null
  # Two zones: the load balancer pays for a public address in each one.
  # Fargate ARM64 is not available in use1-az3.
  subnet_ids = slice(sort([
    for s in data.aws_subnet.default : s.id
    if !(var.cpu_architecture == "ARM64" && s.availability_zone_id == "use1-az3")
  ]), 0, 2)
}

data "aws_vpc" "default" {
  default = true
}

data "aws_subnets" "default" {
  filter {
    name   = "vpc-id"
    values = [data.aws_vpc.default.id]
  }
  filter {
    name   = "default-for-az"
    values = ["true"]
  }
}

data "aws_subnet" "default" {
  for_each = toset(data.aws_subnets.default.ids)
  id       = each.value
}

resource "aws_ecr_repository" "app" {
  name                 = var.name
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration {
    scan_on_push = true
  }
}

resource "aws_ecr_lifecycle_policy" "app" {
  repository = aws_ecr_repository.app.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "keep the 30 most recent images"
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 30 }
      action       = { type = "expire" }
    }]
  })
}

resource "aws_cloudwatch_log_group" "app" {
  name              = "/ecs/${var.name}"
  retention_in_days = 30
}

resource "aws_security_group" "alb" {
  name_prefix = "${var.name}-alb-"
  description = "Public load balancer"
  vpc_id      = data.aws_vpc.default.id
  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_security_group" "task" {
  name_prefix = "${var.name}-task-"
  description = "ECS tasks"
  vpc_id      = data.aws_vpc.default.id
  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_vpc_security_group_ingress_rule" "alb_in" {
  for_each          = toset(local.https ? ["80", "443"] : ["80"])
  security_group_id = aws_security_group.alb.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = tonumber(each.value)
  to_port           = tonumber(each.value)
}

resource "aws_vpc_security_group_egress_rule" "alb_to_task" {
  security_group_id            = aws_security_group.alb.id
  referenced_security_group_id = aws_security_group.task.id
  ip_protocol                  = "tcp"
  from_port                    = var.container_port
  to_port                      = var.container_port
}

resource "aws_vpc_security_group_ingress_rule" "task_from_alb" {
  security_group_id            = aws_security_group.task.id
  referenced_security_group_id = aws_security_group.alb.id
  ip_protocol                  = "tcp"
  from_port                    = var.container_port
  to_port                      = var.container_port
}

# HTTPS only: ECR, S3 layers, CloudWatch Logs, Secrets Manager, HTTPS APIs.
# Add one more egress rule per database/cache port the app needs.
resource "aws_vpc_security_group_egress_rule" "task_https" {
  security_group_id = aws_security_group.task.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
}

resource "aws_lb" "app" {
  name                       = "${var.name}-alb"
  load_balancer_type         = "application"
  security_groups            = [aws_security_group.alb.id]
  subnets                    = local.subnet_ids
  drop_invalid_header_fields = true
}

resource "aws_lb_target_group" "app" {
  name_prefix          = "app-" # max 6 chars
  vpc_id               = data.aws_vpc.default.id
  target_type          = "ip" # required for awsvpc / Fargate
  protocol             = "HTTP"
  port                 = var.container_port
  deregistration_delay = 30
  health_check {
    path                = var.health_check_path
    matcher             = "200-399"
    interval            = 15
    timeout             = 5
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }
  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_lb_listener" "http" {
  load_balancer_arn = aws_lb.app.arn
  port              = 80
  protocol          = "HTTP"
  default_action {
    type             = local.https ? "redirect" : "forward"
    target_group_arn = local.https ? null : aws_lb_target_group.app.arn
    dynamic "redirect" {
      for_each = local.https ? [1] : []
      content {
        port        = "443"
        protocol    = "HTTPS"
        status_code = "HTTP_301"
      }
    }
  }
}

resource "aws_lb_listener" "https" {
  count             = local.https ? 1 : 0
  load_balancer_arn = aws_lb.app.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-Res-PQ-2025-09"
  certificate_arn   = var.certificate_arn
  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.app.arn
  }
}

data "aws_iam_policy_document" "ecs_tasks" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "execution" { # used by ECS to pull images, write logs, read secrets
  name               = "${var.name}-execution"
  assume_role_policy = data.aws_iam_policy_document.ecs_tasks.json
}

resource "aws_iam_role_policy_attachment" "execution" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

resource "aws_iam_role_policy" "secrets" { # add kms:Decrypt if a customer managed key is used
  count = length(var.secrets) > 0 ? 1 : 0
  name  = "read-secrets"
  role  = aws_iam_role.execution.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["secretsmanager:GetSecretValue", "ssm:GetParameters"]
      Resource = values(var.secrets)
    }]
  })
}

resource "aws_iam_role" "task" { # used by the application code; starts with no permissions
  name               = "${var.name}-task"
  assume_role_policy = data.aws_iam_policy_document.ecs_tasks.json
}

resource "aws_ecs_cluster" "app" {
  name = var.name
}

resource "aws_ecs_task_definition" "app" {
  family                   = var.name
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.cpu
  memory                   = var.memory
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = var.cpu_architecture
  }

  container_definitions = jsonencode([{
    name            = "app"
    image           = "${aws_ecr_repository.app.repository_url}:${var.image_tag}"
    essential       = true
    portMappings    = [{ containerPort = var.container_port, protocol = "tcp" }]
    environment     = [for k, v in merge({ PORT = tostring(var.container_port) }, var.environment) : { name = k, value = v }]
    secrets         = [for k, v in var.secrets : { name = k, valueFrom = v }]
    linuxParameters = { initProcessEnabled = true }
    stopTimeout     = 30
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        "awslogs-group"         = aws_cloudwatch_log_group.app.name
        "awslogs-region"        = var.region
        "awslogs-stream-prefix" = "app"
      }
    }
  }])
}

resource "aws_ecs_service" "app" {
  name                               = var.name
  cluster                            = aws_ecs_cluster.app.id
  task_definition                    = aws_ecs_task_definition.app.arn
  desired_count                      = var.desired_count
  launch_type                        = "FARGATE"
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  health_check_grace_period_seconds  = 60
  wait_for_steady_state              = var.desired_count > 0

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  network_configuration {
    subnets          = local.subnet_ids
    security_groups  = [aws_security_group.task.id]
    assign_public_ip = true # default-VPC subnets are public; there is no NAT gateway
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.app.arn
    container_name   = "app"
    container_port   = var.container_port
  }

  timeouts {
    create = "15m"
    update = "15m"
  }

  # If GitHub Actions deploys the images, add:
  # lifecycle { ignore_changes = [task_definition] }

  depends_on = [
    aws_lb_listener.http,
    aws_lb_listener.https,
    aws_iam_role_policy_attachment.execution,
    aws_iam_role_policy.secrets,
    aws_vpc_security_group_egress_rule.task_https,
  ]
}

output "url" {
  value = "${local.https ? "https" : "http"}://${aws_lb.app.dns_name}"
}
output "ecr_repository_url" {
  value = aws_ecr_repository.app.repository_url
}
output "cluster" {
  value = aws_ecs_cluster.app.name
}
output "service" {
  value = aws_ecs_service.app.name
}
output "log_group" {
  value = aws_cloudwatch_log_group.app.name
}
```

## Order

The image repository has to exist before the image, and the image before the service can start:

0. Write this app's `name`, `region`, `container_port` and `health_check_path` into the `default` of those variables. Terraform forgets `-var` values between runs, so a value passed only once would silently go back.
1. Plan and apply with `-var image_tag=none -var desired_count=0`.
2. Build and push the image, tagged with the commit (see `aws-ecs`). The repository address is in `terraform output`.
3. Plan and apply with `-var image_tag=COMMIT -var desired_count=1`.

Roll back by applying the previous `image_tag` with the same `desired_count`.

## Pitfalls

- Tasks can only reach port 443. **Add an egress rule for the database or Redis port**, or connections time out.
- Without `certificate_arn` the site is plain HTTP. Tell the user, and offer to set up a domain and certificate.
- `cpu_architecture` must match the `--platform` the image was built with.
- Image tags can't be overwritten, so pushing the same commit twice fails. That is fine; skip the push.
- Keep `name` to 28 characters.
- ECS ignores a Dockerfile's HEALTHCHECK. The load balancer checks `health_check_path`.
- Some accounts have no default VPC. Then ask the user which network to use.
