#!/usr/bin/env bash
# =============================================================================
# deploy.sh — full deploy: terraform apply + docker build + push + restart
#
# Handles any combination of code, Dockerfile, or Terraform/var changes.
# Terraform apply is idempotent (skips unchanged resources).
# Docker build uses layer caching (fast when only app code changed).
# Container is restarted on EC2 automatically via SSM (no SSH needed).
#
# Usage:
#   ./scripts/deploy.sh               # full deploy (tf + build + push + restart)
#   ./scripts/deploy.sh --tf-only     # terraform apply only
#   ./scripts/deploy.sh --app-only    # docker build + push + restart (skip terraform)
#   ./scripts/deploy.sh --replace-ec2 # full deploy + recreate EC2 instance
#                                       (use when: first deploy, or instance is broken)
# =============================================================================

set -euo pipefail

# Verify .env.prod exists and is gitignored before we bake it into the image
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
if [ ! -f "$SCRIPT_DIR/../.env.prod" ]; then
  echo "ERROR: .env.prod not found. Copy .env.prod.example → .env.prod and fill in values." >&2
  exit 1
fi
if ! git -C "$SCRIPT_DIR/.." check-ignore -q .env.prod; then
  echo "ERROR: .env.prod is not gitignored. Add it before deploying." >&2
  exit 1
fi

export AWS_PROFILE=fyp-web
export AWS_REGION=ap-east-1

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TERRAFORM_DIR="$REPO_ROOT/terraform"

REPLACE_EC2=false
TF_ONLY=false
APP_ONLY=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    --replace-ec2) REPLACE_EC2=true; shift ;;
    --tf-only)     TF_ONLY=true; shift ;;
    --app-only)    APP_ONLY=true; shift ;;
    *) echo "Unknown flag: $1"; exit 1 ;;
  esac
done

# =============================================================================
# Step 1: Terraform apply (skipped with --app-only)
# =============================================================================
if [[ "$APP_ONLY" != true ]]; then
  echo "==> [1/3] terraform apply..."
  cd "$TERRAFORM_DIR"
  terraform apply -auto-approve
  cd "$REPO_ROOT"
fi

[[ "$TF_ONLY" == true ]] && { echo "Done (terraform only)."; exit 0; }

# =============================================================================
# Step 2: Read outputs
# =============================================================================
ECR_URL=$(cd "$TERRAFORM_DIR" && terraform output -raw ecr_repository_url)
INSTANCE_ID=$(cd "$TERRAFORM_DIR" && terraform output -raw instance_id 2>/dev/null || echo "")
APP_NAME=$(cd "$TERRAFORM_DIR" && terraform output -raw app_name 2>/dev/null || echo "gridasset-web")
echo "    ECR:      ${ECR_URL}"
echo "    Instance: ${INSTANCE_ID:-"(unknown — run terraform apply first)"}"

# =============================================================================
# Step 3: Docker build + push
# =============================================================================
echo "==> [2/3] Authenticating Docker to ECR..."
aws ecr get-login-password --region "$AWS_REGION" \
  | docker login --username AWS --password-stdin "${ECR_URL}"

echo "==> [2/3] Building image (no cache — ensures Dockerfile ENV vars are fresh)..."
docker build \
  --no-cache \
  --platform linux/amd64 \
  -t "${ECR_URL}:latest" \
  "$REPO_ROOT"

echo "==> [3/3] Pushing image..."
docker push "${ECR_URL}:latest"

# =============================================================================
# Step 3b: Invalidate /zk/* in CloudFront so stale circuit artifacts are purged
# =============================================================================
CF_DISTRIBUTION_ID=$(cd "$TERRAFORM_DIR" && terraform output -raw cloudfront_distribution_id 2>/dev/null || echo "")
if [[ -n "$CF_DISTRIBUTION_ID" ]]; then
  echo "==> Invalidating CloudFront /zk/* (distribution: ${CF_DISTRIBUTION_ID})..."
  # CloudFront is a global service — its API endpoint is always us-east-1
  aws cloudfront create-invalidation \
    --region us-east-1 \
    --distribution-id "$CF_DISTRIBUTION_ID" \
    --paths "/zk/*" \
    --query "Invalidation.Id" \
    --output text || echo "    Warning: invalidation failed (non-fatal — old artifacts will expire within default_ttl)"
  echo "    Invalidation submitted."
else
  echo "    (Skipping CloudFront invalidation — distribution ID not available)"
fi

# =============================================================================
# Step 4: Recreate EC2 (first deploy or broken instance)
# =============================================================================
if [[ "$REPLACE_EC2" == true ]]; then
  echo "==> Recreating EC2 instance..."
  cd "$TERRAFORM_DIR"
  terraform apply -replace=aws_instance.app -auto-approve
  INSTANCE_ID=$(terraform output -raw instance_id 2>/dev/null || echo "")
  cd "$REPO_ROOT"
fi

# =============================================================================
# Step 5: Restart container on EC2 via SSM (no SSH needed)
# =============================================================================
if [[ -n "$INSTANCE_ID" && "$REPLACE_EC2" != true ]]; then
  echo "==> Redeploying container on EC2 via SSM..."
  COMMAND_ID=$(aws ssm send-command \
    --region "$AWS_REGION" \
    --instance-ids "$INSTANCE_ID" \
    --document-name "AWS-RunShellScript" \
    --parameters 'commands=["sudo bash /usr/local/bin/redeploy.sh"]' \
    --query "Command.CommandId" \
    --output text)
  echo "    SSM command: ${COMMAND_ID}"
  echo "    Waiting for redeploy (pulls new image, stops old container, starts fresh)..."
  aws ssm wait command-executed \
    --region "$AWS_REGION" \
    --command-id "$COMMAND_ID" \
    --instance-id "$INSTANCE_ID" 2>/dev/null || true
  echo "    Done."
fi

# =============================================================================
# Done
# =============================================================================
APP_URL=$(cd "$TERRAFORM_DIR" && terraform output -raw app_url 2>/dev/null || echo "(unknown)")
echo ""
echo "Deploy complete."
echo "  App: ${APP_URL}"
