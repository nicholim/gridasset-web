# =============================================================================
# Outputs
# =============================================================================

output "app_url" {
  description = "Public HTTPS URL of the application (CloudFront)"
  value       = "https://${aws_cloudfront_distribution.app.domain_name}"
}

output "public_ip" {
  description = "Elastic IP address of the EC2 instance"
  value       = aws_eip.app.public_ip
}

output "ecr_repository_url" {
  description = "ECR repository URL — use this to push your Docker image"
  value       = aws_ecr_repository.app.repository_url
}

output "ssh_command" {
  description = "SSH command if you need to debug the instance (requires key pair)"
  value       = "ssh -i your-key.pem ec2-user@${aws_eip.app.public_ip}"
}

output "logs_command" {
  description = "Command to tail the bootstrap log on the instance"
  value       = "ssh -i your-key.pem ec2-user@${aws_eip.app.public_ip} 'sudo tail -f /var/log/user_data.log'"
}

output "aws_region" {
  description = "AWS region"
  value       = var.aws_region
}

output "instance_id" {
  description = "EC2 instance ID — used by deploy.sh to restart the container via SSM"
  value       = aws_instance.app.id
}

output "app_name" {
  description = "Application name (matches the Docker container name)"
  value       = var.app_name
}

output "data_bucket_name" {
  description = "S3 bucket that persists runtime product config (pass as S3_DATA_BUCKET to the container)"
  value       = aws_s3_bucket.data.id
}

output "cloudfront_distribution_id" {
  description = "CloudFront distribution ID — used by deploy.sh to invalidate /zk/* on each deploy"
  value       = aws_cloudfront_distribution.app.id
}
