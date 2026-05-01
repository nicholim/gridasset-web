#!/bin/bash
# =============================================================================
# EC2 bootstrap script (runs once on first boot via user_data)
#
# What this does:
#   1. Installs Docker
#   2. Authenticates to ECR using the instance IAM role (no keys needed)
#   3. Fetches secrets from SSM Parameter Store
#   4. Pulls the Docker image
#   5. Starts the container on port 80
#   6. Configures Docker to restart the container on reboot
# =============================================================================

set -euo pipefail
exec > /var/log/user_data.log 2>&1   # log everything for debugging

# -----------------------------------------------------------------------------
# 1. Install Docker
# -----------------------------------------------------------------------------
dnf update -y
dnf install -y docker
systemctl enable docker
systemctl start docker

# -----------------------------------------------------------------------------
# 2. Authenticate Docker to ECR using the instance role (no credentials needed)
# -----------------------------------------------------------------------------
ECR_URL="${account_id}.dkr.ecr.${aws_region}.amazonaws.com"

aws ecr get-login-password --region ${aws_region} \
  | docker login --username AWS --password-stdin "$ECR_URL"

# -----------------------------------------------------------------------------
# 3. Fetch secrets from SSM Parameter Store
# -----------------------------------------------------------------------------
JWT_SECRET=$(aws ssm get-parameter \
  --name "${jwt_secret_ssm_name}" \
  --with-decryption \
  --region ${aws_region} \
  --query "Parameter.Value" \
  --output text)

POSTMARK_API_KEY=$(aws ssm get-parameter \
  --name "${postmark_api_key_ssm_name}" \
  --with-decryption \
  --region ${aws_region} \
  --query "Parameter.Value" \
  --output text)

FINNHUB_API_KEY=$(aws ssm get-parameter \
  --name "${finnhub_api_key_ssm_name}" \
  --with-decryption \
  --region ${aws_region} \
  --query "Parameter.Value" \
  --output text)

# Server-only paid RPC endpoint. Do NOT expose to the browser.
SEPOLIA_RPC_URL=$(aws ssm get-parameter \
  --name "${sepolia_rpc_url_ssm_name}" \
  --with-decryption \
  --region ${aws_region} \
  --query "Parameter.Value" \
  --output text)

APP_URL="${app_url}"
S3_DATA_BUCKET="${s3_data_bucket}"

# -----------------------------------------------------------------------------
# 4. Pull the image
# -----------------------------------------------------------------------------
IMAGE="$ECR_URL/${app_name}:${ecr_image_tag}"
docker pull "$IMAGE"

# -----------------------------------------------------------------------------
# 5. Start the container
#    - Port 80 on the host maps to the app's container port
#    - --restart unless-stopped means it comes back up after reboot
# -----------------------------------------------------------------------------
docker run -d \
  --name ${app_name} \
  --restart unless-stopped \
  -p 80:${container_port} \
  -e NODE_ENV=production \
  -e PORT=${container_port} \
  -e JWT_SECRET="$JWT_SECRET" \
  -e POSTMARK_API_KEY="$POSTMARK_API_KEY" \
  -e FINNHUB_API_KEY="$FINNHUB_API_KEY" \
  -e POSTMARK_FROM_EMAIL="${postmark_from_email}" \
  -e PRODUCT_CHAIN_RPC_URL="$SEPOLIA_RPC_URL" \
  -e API_CORS_ALLOWED_ORIGINS="$APP_URL" \
  -e MAIN_CHAIN_NAME="${main_chain_name}" \
  -e MAIN_CHAIN_ID="${main_chain_id}" \
  -e S3_DATA_BUCKET="$S3_DATA_BUCKET" \
  -e AWS_REGION="${aws_region}" \
  "$IMAGE"

echo "Bootstrap complete. App running at $APP_URL"

# -----------------------------------------------------------------------------
# 6. Write a redeploy script for future image updates (called by deploy.sh)
#    Pulls the latest image, stops/removes the old container, starts a new one.
#    Secrets are re-fetched from SSM each time so nothing is stored in plaintext.
# -----------------------------------------------------------------------------
cat > /usr/local/bin/redeploy.sh << 'SCRIPT'
#!/bin/bash
set -euo pipefail
exec >> /var/log/redeploy.log 2>&1
echo "=== redeploy $(date) ==="

AWS_REGION="${aws_region}"
ECR_URL="${account_id}.dkr.ecr.${aws_region}.amazonaws.com"
IMAGE="$ECR_URL/${app_name}:${ecr_image_tag}"

aws ecr get-login-password --region "$AWS_REGION" \
  | docker login --username AWS --password-stdin "$ECR_URL"
docker pull "$IMAGE"

JWT_SECRET=$(aws ssm get-parameter --name "${jwt_secret_ssm_name}" \
  --with-decryption --region "$AWS_REGION" --query "Parameter.Value" --output text)
POSTMARK_API_KEY=$(aws ssm get-parameter --name "${postmark_api_key_ssm_name}" \
  --with-decryption --region "$AWS_REGION" --query "Parameter.Value" --output text)
FINNHUB_API_KEY=$(aws ssm get-parameter --name "${finnhub_api_key_ssm_name}" \
  --with-decryption --region "$AWS_REGION" --query "Parameter.Value" --output text)
SEPOLIA_RPC_URL=$(aws ssm get-parameter --name "${sepolia_rpc_url_ssm_name}" \
  --with-decryption --region "$AWS_REGION" --query "Parameter.Value" --output text)

docker stop ${app_name} 2>/dev/null || true
docker rm   ${app_name} 2>/dev/null || true

docker run -d \
  --name ${app_name} \
  --restart unless-stopped \
  -p 80:${container_port} \
  -e NODE_ENV=production \
  -e PORT=${container_port} \
  -e JWT_SECRET="$JWT_SECRET" \
  -e POSTMARK_API_KEY="$POSTMARK_API_KEY" \
  -e FINNHUB_API_KEY="$FINNHUB_API_KEY" \
  -e POSTMARK_FROM_EMAIL="${postmark_from_email}" \
  -e PRODUCT_CHAIN_RPC_URL="$SEPOLIA_RPC_URL" \
  -e API_CORS_ALLOWED_ORIGINS="$APP_URL" \
  -e MAIN_CHAIN_NAME="${main_chain_name}" \
  -e MAIN_CHAIN_ID="${main_chain_id}" \
  -e S3_DATA_BUCKET="${s3_data_bucket}" \
  -e AWS_REGION="${aws_region}" \
  "$IMAGE"

echo "Redeploy complete."
SCRIPT
chmod +x /usr/local/bin/redeploy.sh
