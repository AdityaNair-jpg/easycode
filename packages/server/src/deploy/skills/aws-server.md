# One server on Lightsail or EC2

Checked against the AWS docs in December 2026. For apps that keep files or SQLite on disk, docker-compose setups and small projects. A Lightsail box is $5 a month, an EC2 t4g.micro about $10.

Say plainly what the user takes on: updates, backups, restarts, and downtime when the machine fails or restarts. If the data matters, moving SQLite to a hosted Postgres and using another platform is often the better answer.

## Lightsail

```bash
aws lightsail get-blueprints --query "blueprints[?platform=='LINUX_UNIX'].[blueprintId,name]" --output text
aws lightsail get-bundles --query "bundles[?isActive].[bundleId,price,ramSizeInGb]" --output text
aws lightsail create-instances --instance-names APP --availability-zone REGIONa \
  --blueprint-id BLUEPRINT --bundle-id BUNDLE --user-data file://infra/setup.sh
aws lightsail open-instance-public-ports --instance-name APP --port-info fromPort=443,toPort=443,protocol=TCP
aws lightsail open-instance-public-ports --instance-name APP --port-info fromPort=80,toPort=80,protocol=TCP
aws lightsail allocate-static-ip --static-ip-name APP-ip
aws lightsail attach-static-ip --static-ip-name APP-ip --instance-name APP
```

Look up the blueprint and bundle ids each time, as they change.

## Setting it up

- Put the setup in `infra/setup.sh`: install Docker, then run the app with Docker Compose and `restart: unless-stopped`. It runs once, as root, on first start, and anyone with access to the instance can read it, so keep secrets out.
- Keep data in a named volume or a host folder, never only inside the container.
- Put Caddy in front. It gets and renews HTTPS certificates by itself once a domain points at the static IP.
- Limit SSH (port 22) to the user's own address.

## Backups

- `aws lightsail enable-add-on --resource-name APP --add-on-request addOnType=AutoSnapshot` takes a daily snapshot.
- Copy a live SQLite file with `sqlite3 app.db ".backup copy.db"`. A plain file copy can be corrupt.

Follow it with monitorDeployment, service `http`. Roll back by starting the previous image tag.
