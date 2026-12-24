# AWS Lambda

Checked against the AWS docs in December 2026. Costs about $0 with no traffic. Older knowledge is wrong on one point: functions can now run for 30 minutes, not 15.

| | Web Functions | Container image |
| --- | --- | --- |
| Use for | Node 24 or 26 HTTP servers | Python, Go, Bun, anything in a Dockerfile |
| Regions | us-east-1, us-east-2, us-west-2, ap-northeast-1, eu-west-1 at launch | all |
| Limits | 2 GB memory, 512 MB package, 30 s per request by default and 15 min at most, Arm only | 10 GB memory, 10 GB image, 6 MB bodies |
| AWS CLI | 2.37.13 or later | any version 2 |

Neither can hold WebSockets open, work between requests or keep files. Use `aws-ecs` for that.

## Web Functions

The server must listen on the address in `AWS_LAMBDA_HTTP_ENDPOINT` (`host:port`) within 10 seconds:

```js
const [hostname, port] = (process.env.AWS_LAMBDA_HTTP_ENDPOINT ?? "localhost:3000").split(":");
server.listen({ host: hostname, port: Number(port) });
```

```bash
aws lambda-web deploy --name APP --code ./build --create --endpoint-name prod --timeout-seconds 60
```

- Set `--timeout-seconds` to what the slowest request needs, up to 900. AI answers that stream often need 300. A stream that passes the limit is cut off, usually still with status 200.
- It makes the storage bucket and role if needed, waits, and prints the URL. The endpoint is **public**, so say so.
- It runs on Arm. Packages with native code (sharp, bcrypt, Prisma engines) must be installed for linux/arm64, for example inside a `linux/arm64` container.
- "Active" doesn't prove the server is listening. Always check the URL with monitorDeployment, service `http`.
- Roll back: `aws lambda-web list-web-function-revisions --function-name APP`, then
  `aws lambda-web update-web-function-endpoint --function-name APP --endpoint-name prod --auto-deployment-mode Disabled --revision-weights '[{"revisionId":"OLD","weight":100}]'`

## Container image

Add the Lambda Web Adapter to a normal web server image. The app listens on `PORT` (8080 by default):

```dockerfile
COPY --from=public.ecr.aws/awsguru/aws-lambda-adapter:1.1.0 /lambda-adapter /opt/extensions/lambda-adapter
```

1. Push the image to ECR (see `aws-ecs`), building with `--platform linux/amd64 --provenance=false`.
2. Create the function. It needs a role that trusts `lambda.amazonaws.com` with the `AWSLambdaBasicExecutionRole` policy.
   ```bash
   aws lambda create-function --function-name APP --package-type Image --code ImageUri=IMAGE --role ROLE_ARN --timeout 30 --memory-size 1024
   aws lambda wait function-active-v2 --function-name APP
   aws lambda create-function-url-config --function-name APP --auth-type NONE
   ```
3. A public URL needs **both** permissions. With one, every request gets 403:
   ```bash
   aws lambda add-permission --function-name APP --statement-id url --action lambda:InvokeFunctionUrl --principal '*' --function-url-auth-type NONE
   aws lambda add-permission --function-name APP --statement-id invoke --action lambda:InvokeFunction --principal '*' --invoked-via-function-url
   ```
4. Update with `aws lambda update-function-code --function-name APP --image-uri IMAGE`, then `aws lambda wait function-updated-v2 --function-name APP`.
5. To stream responses, set `AWS_LWA_INVOKE_MODE=response_stream` and the URL's invoke mode to `RESPONSE_STREAM`.

Roll back by pointing `update-function-code` at the previous image tag. Logs: `aws logs tail /aws/lambda/APP --since 10m`.

An HTTP API in front of Lambda cuts requests off at 30 seconds. The function URL doesn't.
