# =============================================================================
# Variables -- Portfolio Management Web
# =============================================================================

variable "aws_region" {
  description = "AWS region to deploy into"
  type        = string
  default     = "ap-east-1"
}

variable "app_name" {
  description = "Application name used for resource naming and tagging"
  type        = string
  default     = "gridasset-web"
}

variable "environment" {
  description = "Deployment environment label"
  type        = string
  default     = "production"
}

variable "vpc_cidr" {
  description = "CIDR block for the VPC"
  type        = string
  default     = "10.0.0.0/16"
}

# -----------------------------------------------------------------------------
# Container
# -----------------------------------------------------------------------------

variable "container_port" {
  type    = number
  default = 3000
}

variable "ecr_image_tag" {
  type    = string
  default = "latest"
}

# -----------------------------------------------------------------------------
# Blockchain
# NOTE: NEXT_PUBLIC_* contract addresses are baked into the Docker image at
# build time (Dockerfile ENV). Changing an address only requires re-running
# `./scripts/deploy.sh --app-only` — no terraform apply needed.
# -----------------------------------------------------------------------------

variable "main_chain_name" {
  description = "Chain name used by the server (e.g. sepolia)"
  type        = string
  default     = "sepolia"
}

variable "main_chain_id" {
  description = "Chain ID (11155111 for Sepolia)"
  type        = string
  default     = "11155111"
}

# -----------------------------------------------------------------------------
# Application
# -----------------------------------------------------------------------------

variable "postmark_from_email" {
  description = "Verified sender address in Postmark"
  type        = string
  default     = ""
}

# -----------------------------------------------------------------------------
# Secrets (SSM Parameter Store paths)
# Create these once before running terraform apply:
#
#   aws ssm put-parameter --region ap-east-1 --profile fyp-web \
#     --name "/gridasset-web/production/jwt-secret" \
#     --type SecureString --value "YOUR_VALUE"
#
# (repeat for postmark-api-key, finnhub-api-key, sepolia-rpc-url)
# -----------------------------------------------------------------------------

variable "jwt_secret_ssm_name" {
  type    = string
  default = "/gridasset-web/production/jwt-secret"
}

variable "postmark_api_key_ssm_name" {
  type    = string
  default = "/gridasset-web/production/postmark-api-key"
}

variable "finnhub_api_key_ssm_name" {
  type    = string
  default = "/gridasset-web/production/finnhub-api-key"
}

variable "sepolia_rpc_url_ssm_name" {
  description = "SSM path for the paid Sepolia RPC URL (server-side only, never in client bundle)"
  type        = string
  default     = "/gridasset-web/production/sepolia-rpc-url"
}
