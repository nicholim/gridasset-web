# =============================================================================
# Portfolio Management Web -- AWS Infrastructure
#
# Single t3.micro EC2 instance running Docker, fronted by CloudFront for HTTPS.
# Secrets are fetched from SSM Parameter Store at boot (no .env files on server).
# No ALB, no NAT Gateway, no Fargate.
#
# Estimated monthly cost (ap-east-1, within 12-month free tier)
#   EC2 t3.micro:   free (750 hrs/month)
#   ECR:            free (500 MB storage/month)
#   CloudFront:     free (1 TB transfer/month)
#   SSM Standard:   always free
#   Elastic IP:     free while attached to running instance
# =============================================================================

terraform {
  required_version = ">= 1.5"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      Application = var.app_name
      Environment = var.environment
      ManagedBy   = "terraform"
    }
  }
}

# -----------------------------------------------------------------------------
# Data sources
# -----------------------------------------------------------------------------

data "aws_availability_zones" "available" {
  state = "available"
}

# Latest Amazon Linux 2023 AMI (free tier eligible, has Docker in extras)
data "aws_ami" "amazon_linux" {
  most_recent = true
  owners      = ["amazon"]

  filter {
    name   = "name"
    values = ["al2023-ami-*-x86_64"]
  }

  filter {
    name   = "virtualization-type"
    values = ["hvm"]
  }
}

data "aws_ssm_parameter" "jwt_secret" {
  name = var.jwt_secret_ssm_name
}

data "aws_ssm_parameter" "postmark_api_key" {
  name = var.postmark_api_key_ssm_name
}

data "aws_ssm_parameter" "finnhub_api_key" {
  name = var.finnhub_api_key_ssm_name
}

data "aws_ssm_parameter" "sepolia_rpc_url" {
  name = var.sepolia_rpc_url_ssm_name
}

# -----------------------------------------------------------------------------
# Current AWS account ID (needed to build the ECR URL)
# -----------------------------------------------------------------------------

data "aws_caller_identity" "current" {}

# =============================================================================
# Networking
# =============================================================================

resource "aws_vpc" "main" {
  cidr_block           = var.vpc_cidr
  enable_dns_support   = true
  enable_dns_hostnames = true

  tags = { Name = "${var.app_name}-vpc" }
}

resource "aws_subnet" "public" {
  vpc_id                  = aws_vpc.main.id
  cidr_block              = cidrsubnet(var.vpc_cidr, 8, 0)
  availability_zone       = data.aws_availability_zones.available.names[0]
  map_public_ip_on_launch = true

  tags = { Name = "${var.app_name}-subnet" }
}

resource "aws_internet_gateway" "main" {
  vpc_id = aws_vpc.main.id

  tags = { Name = "${var.app_name}-igw" }
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.main.id
  }

  tags = { Name = "${var.app_name}-rt" }
}

resource "aws_route_table_association" "public" {
  subnet_id      = aws_subnet.public.id
  route_table_id = aws_route_table.public.id
}

# =============================================================================
# Security Group -- allow HTTP (80) inbound, all outbound
# =============================================================================

resource "aws_security_group" "ec2" {
  name        = "${var.app_name}-sg"
  description = "Allow HTTP inbound and all outbound"
  vpc_id      = aws_vpc.main.id

  ingress {
    description = "HTTP"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  # Uncomment if you need SSH access for debugging
  # ingress {
  #   description = "SSH"
  #   from_port   = 22
  #   to_port     = 22
  #   protocol    = "tcp"
  #   cidr_blocks = ["0.0.0.0/0"]
  # }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = { Name = "${var.app_name}-sg" }
}

# =============================================================================
# ECR -- Container registry
# =============================================================================

resource "aws_ecr_repository" "app" {
  name                 = var.app_name
  image_tag_mutability = "MUTABLE"
  force_delete         = true

  image_scanning_configuration {
    scan_on_push = true
  }

  tags = { Name = "${var.app_name}-ecr" }
}

resource "aws_ecr_lifecycle_policy" "app" {
  repository = aws_ecr_repository.app.name

  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep only the last 3 images"
      selection = {
        tagStatus   = "untagged"
        countType   = "imageCountMoreThan"
        countNumber = 3
      }
      action = { type = "expire" }
    }]
  })
}

# =============================================================================
# IAM -- EC2 instance role (allows ECR pull + SSM read, no keys needed)
# =============================================================================

resource "aws_iam_role" "ec2" {
  name = "${var.app_name}-ec2-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Action    = "sts:AssumeRole"
      Effect    = "Allow"
      Principal = { Service = "ec2.amazonaws.com" }
    }]
  })
}

# ECR: allow pulling images
resource "aws_iam_role_policy" "ecr_pull" {
  name = "${var.app_name}-ecr-pull"
  role = aws_iam_role.ec2.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow"
      Action = [
        "ecr:GetAuthorizationToken",
        "ecr:BatchCheckLayerAvailability",
        "ecr:GetDownloadUrlForLayer",
        "ecr:BatchGetImage",
      ]
      Resource = "*"
    }]
  })
}

# SSM: allow reading the three secret parameters
resource "aws_iam_role_policy" "ssm_read" {
  name = "${var.app_name}-ssm-read"
  role = aws_iam_role.ec2.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow"
      Action = ["ssm:GetParameter", "ssm:GetParameters"]
      Resource = [
        data.aws_ssm_parameter.jwt_secret.arn,
        data.aws_ssm_parameter.postmark_api_key.arn,
        data.aws_ssm_parameter.finnhub_api_key.arn,
        data.aws_ssm_parameter.sepolia_rpc_url.arn,
      ]
    }]
  })
}

# SSM Session Manager: allows `aws ssm start-session` and send-command without SSH
resource "aws_iam_role_policy_attachment" "ssm_core" {
  role       = aws_iam_role.ec2.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

resource "aws_iam_instance_profile" "ec2" {
  name = "${var.app_name}-ec2-profile"
  role = aws_iam_role.ec2.name
}

# =============================================================================
# Elastic IP -- stable public IP that survives instance stop/start
# =============================================================================

resource "aws_eip" "app" {
  domain = "vpc"
  tags   = { Name = "${var.app_name}-eip" }
}

resource "aws_eip_association" "app" {
  instance_id   = aws_instance.app.id
  allocation_id = aws_eip.app.id
}

# =============================================================================
# EC2 Instance
# =============================================================================

resource "aws_instance" "app" {
  ami                    = data.aws_ami.amazon_linux.id
  instance_type          = "t3.micro"
  subnet_id              = aws_subnet.public.id
  vpc_security_group_ids = [aws_security_group.ec2.id]
  iam_instance_profile   = aws_iam_instance_profile.ec2.name

  # 30 GB = free-tier ceiling; Amazon Linux 2023 AMI snapshot requires >= 30 GB
  root_block_device {
    volume_size = 30
    volume_type = "gp2"
  }

  # user_data runs once on first boot.
  # It installs Docker, authenticates to ECR, pulls the image,
  # fetches secrets from SSM, and starts the container.
  user_data = base64encode(templatefile("${path.module}/user_data.sh", {
    aws_region      = var.aws_region
    account_id      = data.aws_caller_identity.current.account_id
    app_name        = var.app_name
    ecr_image_tag   = var.ecr_image_tag
    container_port  = var.container_port

    # SSM parameter names (the script fetches the values at boot)
    jwt_secret_ssm_name       = var.jwt_secret_ssm_name
    postmark_api_key_ssm_name = var.postmark_api_key_ssm_name
    finnhub_api_key_ssm_name  = var.finnhub_api_key_ssm_name
    sepolia_rpc_url_ssm_name  = var.sepolia_rpc_url_ssm_name

    # Plain env vars passed to the container at runtime
    postmark_from_email = var.postmark_from_email
    main_chain_name     = var.main_chain_name
    main_chain_id       = var.main_chain_id

    # CloudFront URL is resolved by Terraform before EC2 boots
    app_url = "https://${aws_cloudfront_distribution.app.domain_name}"

    # S3 bucket for runtime product config persistence
    s3_data_bucket = aws_s3_bucket.data.id
  }))

  tags = { Name = var.app_name }
}

# =============================================================================
# S3 Data Bucket — persists runtime product config across container restarts
# =============================================================================

resource "aws_s3_bucket" "data" {
  bucket        = "${var.app_name}-data-${data.aws_caller_identity.current.account_id}"
  force_destroy = false

  tags = { Name = "${var.app_name}-data" }
}

resource "aws_s3_bucket_versioning" "data" {
  bucket = aws_s3_bucket.data.id
  versioning_configuration { status = "Enabled" }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "data" {
  bucket = aws_s3_bucket.data.id
  rule {
    apply_server_side_encryption_by_default { sse_algorithm = "AES256" }
  }
}

resource "aws_s3_bucket_public_access_block" "data" {
  bucket                  = aws_s3_bucket.data.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# Allow the EC2 instance role to read and write objects in the data bucket
resource "aws_iam_role_policy" "s3_data" {
  name = "${var.app_name}-s3-data"
  role = aws_iam_role.ec2.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow"
      Action = [
        "s3:GetObject",
        "s3:PutObject",
        "s3:DeleteObject",
        "s3:ListBucket",
      ]
      Resource = [
        aws_s3_bucket.data.arn,
        "${aws_s3_bucket.data.arn}/*",
      ]
    }]
  })
}

# =============================================================================
# CloudFront — HTTPS termination in front of EC2
# Uses the free *.cloudfront.net certificate; no custom domain needed.
# =============================================================================

resource "aws_cloudfront_distribution" "app" {
  enabled      = true
  comment      = "${var.app_name} app"
  http_version = "http2"
  price_class  = "PriceClass_All"

  origin {
    # CloudFront requires a DNS hostname, not a raw IP.
    # AWS EIP hostnames follow ec2-A-B-C-D.<region>.compute.amazonaws.com
    domain_name = "ec2-${replace(aws_eip.app.public_ip, ".", "-")}.${var.aws_region}.compute.amazonaws.com"
    origin_id   = "ec2"

    custom_origin_config {
      http_port              = 80
      https_port             = 443
      origin_protocol_policy = "http-only"
      origin_ssl_protocols   = ["TLSv1.2"]
    }
  }

  # ---------------------------------------------------------------------------
  # ZK circuit artifacts — long-lived, immutable, served from /zk/*
  # Cached at the edge for 1 year; no auth cookies or query strings needed.
  # ---------------------------------------------------------------------------
  ordered_cache_behavior {
    path_pattern           = "/zk/*"
    target_origin_id       = "ec2"
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    compress               = true

    forwarded_values {
      query_string = false
      headers      = ["Origin"]
      cookies { forward = "none" }
    }

    min_ttl     = 0
    default_ttl = 86400     # 1 day
    max_ttl     = 31536000  # 1 year
  }

  default_cache_behavior {
    target_origin_id       = "ec2"
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["DELETE", "GET", "HEAD", "OPTIONS", "PATCH", "POST", "PUT"]
    cached_methods         = ["GET", "HEAD"]
    compress               = true

    # Forward everything so Next.js auth cookies and API routes work correctly
    forwarded_values {
      query_string = true
      headers      = ["*"]
      cookies { forward = "all" }
    }

    # No caching — Next.js handles its own cache headers for static assets
    min_ttl     = 0
    default_ttl = 0
    max_ttl     = 0
  }

  restrictions {
    geo_restriction { restriction_type = "none" }
  }

  viewer_certificate {
    cloudfront_default_certificate = true
  }

  tags = { Name = "${var.app_name}-cdn" }
}
