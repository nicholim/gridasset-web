# Dependency Versions

Pinned versions for reproducibility. Update this table when bumping a major dependency.

See `README.md` for architecture overview and `docs/DEPLOYMENT.md` for AWS deployment.

## Frontend

| Package | Version | Purpose |
|---------|---------|---------|
| next | 16.1.6 | React framework (App Router, SSR) |
| react | 19.2.4 | UI library |
| react-dom | 19.2.4 | DOM renderer |
| typescript | 5.x | Type-safe JavaScript |
| tailwindcss | 4.x | Utility-first CSS |
| ethers | 6.16.0 | Ethereum interaction |
| snarkjs | 0.7.6 | Groth16 ZK proof generation (browser) |
| circomlibjs | 0.1.7 | Poseidon hashing (off-chain commitment generation) |
| chart.js | 4.5.1 | Data visualisation |
| react-chartjs-2 | 5.3.1 | React wrapper for Chart.js |
| chartjs-adapter-date-fns | 3.0.0 | Date scale adapter for Chart.js |
| chartjs-plugin-zoom | 2.2.0 | Zoom + pan on performance charts |
| chartjs-plugin-crosshair | 2.0.0 | Crosshair / synced tooltips |
| jspdf | 4.0.0 | Client-side PDF generation |
| jspdf-autotable | 5.0.7 | Table support for jsPDF |
| html2canvas | 1.4.1 | DOM-to-canvas (PDF screenshots) |
| date-fns | 4.1.0 | Date utilities |
| socket.io-client | 4.8.3 | Real-time WebSocket communication |
| @web3icons/react | 4.1.17 | Cryptocurrency token icons |
| jsonwebtoken | 9.0.3 | JWT authentication |
| bcryptjs | 3.0.3 | Password hashing |
| @aws-sdk/client-s3 | 3.x | Product config persistence to S3 (via EC2 instance role) |
| redis | 5.10.0 | Optional cache client used by sign-in nonce + rate-limit code in `src/lib/redis.ts`. When `REDIS_URL` is unset (current production default — no Redis is provisioned), the wrapper transparently falls back to an in-process `Map`. |

## Testing

| Package | Version | Purpose |
|---------|---------|---------|
| jest | 29.7.0 | Unit test framework |
| @testing-library/react | 16.3.2 | React component testing |
| fast-check | 4.5.3 | Property-based testing |
| eslint | 10.0.2 | Code quality |

## Infrastructure

| Tool | Version | Purpose |
|------|---------|---------|
| Terraform | ≥ 1.5 | AWS infrastructure provisioning (EC2, ECR, S3, CloudFront, IAM, VPC) |
| Docker | latest | Container build + runtime (multi-stage Next.js standalone) |
| Node.js | 18+ | Runtime |
| AWS CLI | v2 | ECR auth, SSM, EC2, S3, CloudFront invalidation |
| EC2 | t3.micro | Single-instance host in `ap-east-1` (free tier) |
