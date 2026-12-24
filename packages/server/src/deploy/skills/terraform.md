# Terraform

Checked against the Terraform and AWS provider docs in December 2026: Terraform 1.17, AWS provider 6. OpenTofu (`tofu`) takes the same commands. If neither is installed, ask the user to install one, or use a CloudFormation template with `aws cloudformation deploy`, which needs only the AWS CLI.

Put the code in `infra/`. Templates: a static site is below, a container service is in the `terraform-ecs` skill.

## Applying safely

```bash
terraform -chdir=infra fmt
terraform -chdir=infra init -input=false
terraform -chdir=infra validate
terraform -chdir=infra plan -input=false -out=tfplan
```

Those run without asking. Then tell the user what the plan creates, changes and **destroys or replaces**, with the monthly cost, before asking to run it:

```bash
terraform -chdir=infra apply -input=false tfplan
```

- Apply only a saved plan. Never use `-auto-approve` or `-lock=false`.
- An apply can take 15 minutes. If it outlasts the wait, follow it with checkCommand. Never stop it because it is slow: that can lose the state and leave it locked.
- A failed apply is not undone. Fix the cause and plan again. "Saved plan is stale" also means plan again.
- "Error acquiring the state lock": ask the user whether another run is active before `terraform force-unlock ID`.
- If `errored.tfstate` appears, don't apply again. It holds the only record of what was created. Save it with `terraform state push errored.tfstate`.
- Plan and state files contain secrets in plain text. Read values with `terraform output`, which hides sensitive ones.

## State

Local state is fine for one person trying things out, but it is lost with the folder. For anything real, use an S3 bucket with versioning. Creating it needs the user's yes:

```bash
aws s3api create-bucket --bucket tfstate-ACCOUNT-REGION --region REGION
aws s3api put-bucket-versioning --bucket tfstate-ACCOUNT-REGION --versioning-configuration Status=Enabled
```

Outside us-east-1, `create-bucket` also needs `--create-bucket-configuration LocationConstraint=REGION`.

```hcl
backend "s3" {
  bucket       = "tfstate-ACCOUNT-REGION"
  key          = "APP/prod/terraform.tfstate"
  region       = "REGION"
  encrypt      = true
  use_lockfile = true # off by default; dynamodb_table is deprecated
}
```

## .gitignore

Commit `.terraform.lock.hcl`. Ignore these:

```
.terraform/
*.tfstate
*.tfstate.*
.terraform.tfstate.lock.info
*.tfvars
*.tfvars.json
tfplan
*.tfplan
crash.log
crash.*.log
override.tf
*_override.tf
.terraformrc
terraform.rc
```

## Static site: S3 and CloudFront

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
variable "name" {
  type = string
}
variable "domain_names" {
  type    = list(string)
  default = []
}
variable "acm_certificate_arn" { # must be issued in us-east-1
  type    = string
  default = null
}

data "aws_caller_identity" "current" {}

data "aws_cloudfront_cache_policy" "optimized" {
  name = "Managed-CachingOptimized"
}

resource "aws_s3_bucket" "site" {
  bucket = "${var.name}-site-${data.aws_caller_identity.current.account_id}"
}

resource "aws_s3_bucket_public_access_block" "site" {
  bucket                  = aws_s3_bucket.site.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "site" {
  bucket = aws_s3_bucket.site.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_cloudfront_origin_access_control" "site" {
  name                              = "${var.name}-site"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_distribution" "site" {
  enabled             = true
  is_ipv6_enabled     = true
  comment             = var.name
  default_root_object = "index.html"
  http_version        = "http2and3"
  price_class         = "PriceClass_100"
  aliases             = var.domain_names

  origin {
    origin_id                = "s3"
    domain_name              = aws_s3_bucket.site.bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.site.id
  }

  default_cache_behavior {
    target_origin_id       = "s3"
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    cache_policy_id        = data.aws_cloudfront_cache_policy.optimized.id
    viewer_protocol_policy = "redirect-to-https"
    compress               = true
  }

  # SPA fallback. S3 answers 403 (not 404) for a missing key because CloudFront has no s3:ListBucket.
  # Remove this block for multi-page/static-export sites.
  custom_error_response {
    error_code            = 403
    response_code         = 200
    response_page_path    = "/index.html"
    error_caching_min_ttl = 0
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    cloudfront_default_certificate = var.acm_certificate_arn == null
    acm_certificate_arn            = var.acm_certificate_arn
    ssl_support_method             = var.acm_certificate_arn == null ? null : "sni-only"
    minimum_protocol_version       = var.acm_certificate_arn == null ? null : "TLSv1.2_2021"
  }
}

data "aws_iam_policy_document" "site" {
  statement {
    sid       = "AllowCloudFrontRead"
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.site.arn}/*"]
    principals {
      type        = "Service"
      identifiers = ["cloudfront.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "AWS:SourceArn"
      values   = [aws_cloudfront_distribution.site.arn]
    }
  }
}

resource "aws_s3_bucket_policy" "site" {
  bucket     = aws_s3_bucket.site.id
  policy     = data.aws_iam_policy_document.site.json
  depends_on = [aws_s3_bucket_public_access_block.site]
}

output "bucket" {
  value = aws_s3_bucket.site.id
}
output "distribution_id" {
  value = aws_cloudfront_distribution.site.id
}
output "url" {
  value = "https://${aws_cloudfront_distribution.site.domain_name}"
}
```

Upload and refresh the cache as in the `aws-static` skill.

## Provider 6 changes that older examples get wrong

- Most resources take a `region` argument, so a us-east-1 certificate no longer needs a second provider.
- `data.aws_region.current.name` is now `.region`.
- CloudFront uses `cache_policy_id`, not `forwarded_values`.
- Security group rules are their own resources: `aws_vpc_security_group_ingress_rule` and `_egress_rule`. Don't mix them with inline rules.
