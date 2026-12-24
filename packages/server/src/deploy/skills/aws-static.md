# Static sites on S3 and CloudFront

Checked against the AWS docs in December 2026. Costs about $0 a month at low traffic.

Files sit in a private bucket. CloudFront serves them over HTTPS and reads the bucket through Origin Access Control (OAC). Don't turn on S3 website hosting: OAC doesn't work with it, and it would make the bucket public.

## Steps

1. Find the build command and output folder (`dist`, `build`, `out`), run the build, and check the folder has an index.html.
2. Create the bucket and distribution with infrastructure code. Load the `terraform` skill for a complete template, or use the CloudFormation one below when Terraform isn't installed.
3. Upload. Hashed assets can be cached forever, HTML must not be:
   ```bash
   aws s3 sync dist/ s3://BUCKET/ --exclude "*.html" --cache-control "public,max-age=31536000,immutable"
   aws s3 sync dist/ s3://BUCKET/ --exclude "*" --include "*.html" --cache-control "no-cache"
   ```
   Only use the first line's cache header if file names contain a hash. Leave out `--delete` unless the user agrees, since it removes remote files.
4. Refresh the cache: `aws cloudfront create-invalidation --distribution-id ID --paths "/*"`. The first 1,000 paths a month are free, and `/*` counts as one.
5. Follow it: monitorDeployment with service `cloudfront` and the distribution id, then `http` on the site. A new distribution takes several minutes.

## CloudFormation template

`aws cloudformation deploy --template-file infra/site.yaml --stack-name NAME-site` creates it, and waits. No IAM capability is needed.

```yaml
AWSTemplateFormatVersion: "2010-09-09"
Description: Static site on S3 and CloudFront
Resources:
  Bucket:
    Type: AWS::S3::Bucket
    DeletionPolicy: Retain
    UpdateReplacePolicy: Retain
    Properties:
      PublicAccessBlockConfiguration:
        BlockPublicAcls: true
        BlockPublicPolicy: true
        IgnorePublicAcls: true
        RestrictPublicBuckets: true
  AccessControl:
    Type: AWS::CloudFront::OriginAccessControl
    Properties:
      OriginAccessControlConfig:
        Name: !Sub "${AWS::StackName}-oac"
        OriginAccessControlOriginType: s3
        SigningBehavior: always
        SigningProtocol: sigv4
  Distribution:
    Type: AWS::CloudFront::Distribution
    Properties:
      DistributionConfig:
        Enabled: true
        DefaultRootObject: index.html
        HttpVersion: http2and3
        PriceClass: PriceClass_100
        Origins:
          - Id: site
            DomainName: !GetAtt Bucket.RegionalDomainName
            OriginAccessControlId: !Ref AccessControl
            S3OriginConfig:
              OriginAccessIdentity: ""
        DefaultCacheBehavior:
          TargetOriginId: site
          ViewerProtocolPolicy: redirect-to-https
          Compress: true
          # The managed CachingOptimized policy
          CachePolicyId: 658327ea-f89d-4fab-a63d-7e88639e58f6
        # For single-page apps only: unknown paths load index.html
        CustomErrorResponses:
          - { ErrorCode: 403, ResponseCode: 200, ResponsePagePath: /index.html, ErrorCachingMinTTL: 0 }
  BucketPolicy:
    Type: AWS::S3::BucketPolicy
    Properties:
      Bucket: !Ref Bucket
      PolicyDocument:
        Version: "2012-10-17"
        Statement:
          - Effect: Allow
            Principal: { Service: cloudfront.amazonaws.com }
            Action: s3:GetObject
            Resource: !Sub "${Bucket.Arn}/*"
            Condition:
              StringEquals:
                AWS:SourceArn: !Sub "arn:${AWS::Partition}:cloudfront::${AWS::AccountId}:distribution/${Distribution}"
Outputs:
  BucketName: { Value: !Ref Bucket }
  DistributionId: { Value: !Ref Distribution }
  Url: { Value: !Sub "https://${Distribution.DomainName}" }
```

Sites that generate a page per route (Astro, Eleventy, Next.js export) should drop `CustomErrorResponses` and need a CloudFront Function that turns `/about` into `/about/index.html`.

## Pitfalls

- 403 on every page: the bucket policy is missing or names another distribution, or index.html isn't at the top of the bucket.
- A custom domain needs a certificate in us-east-1, whatever region the bucket is in.
- Roll back by uploading the previous build again and invalidating. Turn on bucket versioning if the user wants more.
- Deleting the stack leaves the bucket, because of `DeletionPolicy: Retain`.
