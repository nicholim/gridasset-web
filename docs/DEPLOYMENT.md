# Deployment Guide

Deploys the Next.js app to a **t3.micro EC2 instance** on AWS (ap-east-1), fronted by **CloudFront** for HTTPS.
Secrets live in SSM Parameter Store and are fetched at boot — no `.env` files on the server.

```
Your machine
  └── ./scripts/deploy.sh
        ├── terraform apply              → provisions EC2 + ECR + CloudFront + S3 + IAM + VPC
        ├── docker build --no-cache      → builds image with env vars baked in
        ├── docker push                  → uploads image to ECR
        ├── cloudfront create-invalidation /zk/* → purges stale ZK circuit artifacts
        └── SSM send-command             → EC2 pulls new image, restarts container
```

---

## Prerequisites

- [AWS CLI](https://docs.aws.amazon.com/cli/latest/userguide/install-cliv2.html) configured with profile `fyp-web`
- [Terraform](https://developer.hashicorp.com/terraform/install) >= 1.5
- [Docker](https://docs.docker.com/get-docker/) (with buildx for Apple Silicon)
- AWS account with `ap-east-1` (Hong Kong) opt-in enabled

Enable the region once if you haven't already:

```bash
aws account enable-region --region-name ap-east-1 --profile fyp-web
```

---

## First-Time Setup

### 1. Store secrets in SSM Parameter Store

Run once before the first `terraform apply`. Values come from `.env.local`.

```bash
aws ssm put-parameter --region ap-east-1 --profile fyp-web \
  --name "/gridasset-web/production/jwt-secret" \
  --type SecureString --value "YOUR_JWT_SECRET"

aws ssm put-parameter --region ap-east-1 --profile fyp-web \
  --name "/gridasset-web/production/postmark-api-key" \
  --type SecureString --value "YOUR_POSTMARK_API_KEY"

aws ssm put-parameter --region ap-east-1 --profile fyp-web \
  --name "/gridasset-web/production/finnhub-api-key" \
  --type SecureString --value "YOUR_FINNHUB_API_KEY"

aws ssm put-parameter --region ap-east-1 --profile fyp-web \
  --name "/gridasset-web/production/sepolia-rpc-url" \
  --type SecureString --value "https://eth-sepolia.g.alchemy.com/v2/YOUR_KEY"
```

### 2. Initialise Terraform

```bash
cd terraform
terraform init
```

### 3. First deploy

```bash
./scripts/deploy.sh --replace-ec2
```

This runs terraform apply, builds and pushes the Docker image, then recreates the EC2 instance.
The new instance runs `user_data.sh` on first boot: installs Docker, authenticates to ECR,
fetches secrets from SSM, and starts the container on port 80.

CloudFront sits in front of EC2 and provides the public HTTPS URL.
The URL is printed at the end of the deploy script and also available via:

```bash
cd terraform && terraform output app_url
```

### 4. Seed the S3 products config (first deploy only)

After `terraform apply` completes, copy the bundled products config to S3 so the container
picks it up on first boot:

```bash
BUCKET=$(cd terraform && terraform output -raw data_bucket_name)
aws s3 cp src/config/appConfig.json s3://$BUCKET/config/products.json --profile fyp-web
```

Until this is done the container falls back to the bundled `appConfig.json` products array.

---

## Day-to-Day Deploys

```bash
./scripts/deploy.sh               # full deploy: terraform + build + push + restart
./scripts/deploy.sh --app-only    # skip terraform; just build + push + restart
./scripts/deploy.sh --tf-only     # terraform apply only (no docker build)
./scripts/deploy.sh --replace-ec2 # full deploy + recreate EC2 instance
```

| Scenario | Command |
|---|---|
| Code or Dockerfile change | `--app-only` |
| Contract address change | `--app-only` (addresses are baked in Dockerfile `ENV`) |
| Terraform / infra change | plain `./scripts/deploy.sh` |
| EC2 is broken / first deploy | `--replace-ec2` |

> **Note**: EC2 recreation (`--replace-ec2`) takes ~5 minutes for user_data.sh to complete
> after the script exits. The app won't respond until the bootstrap finishes.

---

## Env Vars: Build-time vs Runtime

### Build-time (`NEXT_PUBLIC_*` — Dockerfile `ENV`)

These are baked into the JavaScript bundle at `next build`. **Runtime `-e` flags have no effect on them.**
To change a value: update the `ENV` line in `Dockerfile` and run `--app-only`.

| Var | Where set |
|---|---|
| `NEXT_PUBLIC_ENABLE_PRIVATE_KEY_AUTH` | Dockerfile |
| `NEXT_PUBLIC_REGISTRY_ADDRESS` | Dockerfile |
| `NEXT_PUBLIC_FACTORY_ADDRESS` | Dockerfile |
| `NEXT_PUBLIC_PRIVATE_TRADE_*_ADDRESS` | Dockerfile |
| `NEXT_PUBLIC_LOCAL_RPC_URL` | Dockerfile |
| `NEXT_PUBLIC_LOCAL_CHAIN_ID` | Dockerfile |

### Runtime (server-only — fetched from SSM at boot)

Injected as container env vars by `user_data.sh` and `redeploy.sh`. Never in the JS bundle.

| Var | SSM path |
|---|---|
| `JWT_SECRET` | `/gridasset-web/production/jwt-secret` |
| `POSTMARK_API_KEY` | `/gridasset-web/production/postmark-api-key` |
| `FINNHUB_API_KEY` | `/gridasset-web/production/finnhub-api-key` |
| `SEPOLIA_RPC_URL` | `/gridasset-web/production/sepolia-rpc-url` |

---

## Rotating a Secret

```bash
aws ssm put-parameter --region ap-east-1 --profile fyp-web \
  --name "/gridasset-web/production/jwt-secret" \
  --type SecureString --overwrite --value "NEW_SECRET"
```

Then restart the container to pick up the new value:

```bash
aws ssm send-command --region ap-east-1 --profile fyp-web \
  --instance-ids $(cd terraform && terraform output -raw instance_id) \
  --document-name "AWS-RunShellScript" \
  --parameters 'commands=["sudo bash /usr/local/bin/redeploy.sh"]' \
  --query "Command.CommandId" --output text
```

---

## Debugging (no SSH needed — uses SSM Session Manager)

```bash
INSTANCE_ID=$(cd terraform && terraform output -raw instance_id)

# Tail bootstrap log
aws ssm send-command --region ap-east-1 --profile fyp-web \
  --instance-ids "$INSTANCE_ID" --document-name "AWS-RunShellScript" \
  --parameters 'commands=["sudo tail -50 /var/log/user_data.log"]' \
  --query "Command.CommandId" --output text

# Tail redeploy log
aws ssm send-command --region ap-east-1 --profile fyp-web \
  --instance-ids "$INSTANCE_ID" --document-name "AWS-RunShellScript" \
  --parameters 'commands=["sudo tail -30 /var/log/redeploy.log"]' \
  --query "Command.CommandId" --output text

# Check running container
aws ssm send-command --region ap-east-1 --profile fyp-web \
  --instance-ids "$INSTANCE_ID" --document-name "AWS-RunShellScript" \
  --parameters 'commands=["sudo docker ps -a && sudo docker logs --tail 50 gridasset-web"]' \
  --query "Command.CommandId" --output text
```

Fetch output (replace `<CMD_ID>`):

```bash
aws ssm get-command-invocation --region ap-east-1 --profile fyp-web \
  --command-id <CMD_ID> --instance-id "$INSTANCE_ID" \
  --query "StandardOutputContent" --output text
```

---

## Infrastructure Overview

| Resource | Details |
|---|---|
| EC2 | `t3.micro`, Amazon Linux 2023, 30 GB gp2, ap-east-1 |
| ECR | `gridasset-web`, lifecycle keeps last 3 images |
| CloudFront | Free `*.cloudfront.net` cert; TTL=0 default (Next.js controls caching); `/zk/*` cached 1 year |
| Elastic IP | Stable public IP, survives instance stop/start |
| S3 | `gridasset-web-data-{account_id}` — persists product config across container restarts |
| IAM | Instance role: ECR pull + SSM read + SSM Session Manager + S3 read/write on data bucket |
| VPC | Dedicated VPC, single public subnet |

---

## Cost

| Resource | Free tier | After free tier |
|---|---|---|
| EC2 t3.micro | 750 hrs/month (12 months) | ~$8/month |
| ECR | 500 MB free | ~$0.10/GB |
| CloudFront | 1 TB transfer + 10M requests/month free | ~$0.09/GB |
| S3 | 5 GB + 20k GET + 2k PUT free (12 months) | ~$0.023/GB |
| SSM Standard | Always free | free |
| Elastic IP | Free while attached | free |

One t3.micro running 24/7 = 744 hrs/month — within the 750 hr free tier limit.

---

## Tearing Down

```bash
cd terraform && terraform destroy
```

SSM parameters are not managed by Terraform; delete them manually if needed:

```bash
for param in jwt-secret postmark-api-key finnhub-api-key sepolia-rpc-url; do
  aws ssm delete-parameter --region ap-east-1 --profile fyp-web \
    --name "/gridasset-web/production/$param"
done
```
