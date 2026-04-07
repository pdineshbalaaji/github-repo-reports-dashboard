# GitHub Repo Reports Dashboard

A serverless application that captures GitHub repository traffic and statistics data — which GitHub only retains for 14 days — and persists it for long-term historical analysis. View trends, compare repos, and never lose your traffic data again.

## Features

- **Traffic Data Retention** — Views, clones, referrers, and popular paths stored beyond GitHub's 14-day limit
- **Repository Statistics** — Weekly commit activity, code frequency, and contributor stats
- **Interactive Dashboard** — Line charts, bar charts, and summary cards with date range and repo filters
- **Issues & Pull Requests** — View open issues and PRs with label filtering directly from the dashboard
- **Scheduled Ingestion** — Automatic data collection every 13 days (1-day safety buffer)
- **On-Demand Refresh** — Pull latest data anytime with one click
- **Role-Based Access** — Admin and viewer roles via Amazon Cognito
- **Per-Repo Access Control** — Admins can restrict which viewers see which repositories
- **Fully Serverless** — Lambda, API Gateway, DynamoDB, CloudFront, EventBridge — pay only for what you use

## Architecture

```
┌─────────────┐     ┌──────────────┐     ┌─────────────────┐
│  CloudFront  │────▶│   S3 Bucket   │     │  EventBridge     │
│  (HTTPS CDN) │     │  (React SPA)  │     │  (13-day cron)   │
└──────┬───────┘     └───────────────┘     └────────┬─────────┘
       │                                            │
       ▼                                            ▼
┌──────────────┐     ┌──────────────┐     ┌─────────────────┐
│  API Gateway  │────▶│  API Lambda   │────▶│ Ingestion Lambda │
│  (HTTP API)   │     │  (Node.js)    │     │  (Node.js)       │
└──────┬───────┘     └──────┬───────┘     └────────┬─────────┘
       │                    │                       │
       ▼                    ▼                       ▼
┌──────────────┐     ┌──────────────┐     ┌─────────────────┐
│   Cognito     │     │  DynamoDB     │     │  GitHub API      │
│  (JWT Auth)   │     │  (On-demand)  │     │  (Traffic/Stats)  │
└───────────────┘     └──────────────┘     └─────────────────┘
                             │
                      ┌──────────────┐
                      │   Secrets     │
                      │   Manager     │
                      │  (GitHub PATs)│
                      └──────────────┘
```

## Prerequisites

- [Node.js](https://nodejs.org/) 20+
- [AWS CLI](https://aws.amazon.com/cli/) configured with credentials
- [AWS CDK](https://docs.aws.amazon.com/cdk/latest/guide/getting_started.html) v2
- A GitHub [Personal Access Token](https://github.com/settings/tokens) with `repo` scope

## Quick Start

### 1. Clone and install

```bash
git clone https://github.com/pdineshbalaaji/github-repo-reports-dashboard.git
cd github-repo-reports-dashboard
npm install
```

### 2. Bootstrap CDK (first time only)

```bash
cd cdk
npx cdk bootstrap --profile <your-aws-profile>
```

### 3. Deploy

```bash
# Build the frontend
cd frontend
npx vite build
cd ..

# Deploy the stack
cd cdk
npx cdk deploy --profile <your-aws-profile>
```

The deploy output will show:

| Output | Description |
|--------|-------------|
| `CloudFrontUrl` | Dashboard URL |
| `ApiUrl` | API Gateway endpoint |
| `UserPoolId` | Cognito User Pool ID |
| `UserPoolClientId` | Cognito App Client ID |
| `UserPoolDomainUrl` | Cognito Hosted UI URL |

### 4. Configure the frontend

Create `frontend/.env` with the values from the deploy output:

```env
VITE_COGNITO_USER_POOL_ID=<UserPoolId>
VITE_COGNITO_CLIENT_ID=<UserPoolClientId>
VITE_COGNITO_DOMAIN=<UserPoolDomainUrl hostname>
VITE_API_URL=<ApiUrl>
```

Then rebuild and redeploy:

```bash
cd frontend && npx vite build && cd ../cdk && npx cdk deploy --profile <your-aws-profile>
```

### 5. Create an admin user

```bash
aws cognito-idp admin-create-user \
  --user-pool-id <UserPoolId> \
  --username "<email>" \
  --user-attributes Name=email,Value=<email> Name=email_verified,Value=true \
  --desired-delivery-mediums EMAIL

aws cognito-idp admin-add-user-to-group \
  --user-pool-id <UserPoolId> \
  --username "<email>" \
  --group-name admin
```

### 6. Add repositories

1. Open the CloudFront URL and log in
2. Go to **Config** page
3. Add a GitHub repo URL and PAT
4. Optionally restrict viewer access by adding specific email addresses

## User Roles

| Role | Capabilities |
|------|-------------|
| **admin** | View all repos, add/edit/remove repos, manage viewer access |
| **viewer** | View only repos where their email is in the `visibleTo` list |

### Adding a viewer

```bash
aws cognito-idp admin-create-user \
  --user-pool-id <UserPoolId> \
  --username "<email>" \
  --user-attributes Name=email,Value=<email> Name=email_verified,Value=true \
  --desired-delivery-mediums EMAIL

aws cognito-idp admin-add-user-to-group \
  --user-pool-id <UserPoolId> \
  --username "<email>" \
  --group-name viewer
```

Then add their email to specific repos via the Config page.

## Project Structure

```
├── backend/
│   ├── api-handler/        # API Lambda — routes, auth, queries
│   ├── ingestion-handler/  # Ingestion Lambda — GitHub API fetcher
│   └── shared/             # Shared types, validators, constants
├── frontend/
│   └── src/
│       ├── api/            # API client
│       ├── auth/           # Cognito auth context
│       ├── components/     # Charts, filters, panels
│       └── pages/          # Dashboard, Config, Login pages
├── cdk/
│   ├── bin/                # CDK app entry point
│   └── lib/                # Stack definition
└── package.json            # Root workspace config
```

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React, Vite, Recharts |
| API | API Gateway HTTP API, Lambda (Node.js 20) |
| Auth | Amazon Cognito (JWT) |
| Database | DynamoDB (on-demand, TTL 2 years) |
| Secrets | AWS Secrets Manager |
| Hosting | S3 + CloudFront (HTTPS, PriceClass_100) |
| Scheduler | Amazon EventBridge |
| IaC | AWS CDK v2 (TypeScript) |
| Monitoring | CloudWatch Alarms + SNS |

## Cost

Designed to be cost-effective for small-to-medium workloads:

- DynamoDB on-demand — pay per request
- Lambda — 128-256 MB, seconds of execution
- API Gateway HTTP API — cheaper than REST API
- CloudFront PriceClass_100 — lowest-cost edge locations
- EventBridge — one rule, triggers every 13 days

Typical cost for monitoring 5-10 repos: **< $1/month**.

## Development

```bash
# Run backend tests
cd backend && npx vitest --run

# Run frontend tests
cd frontend && npx vitest --run

# Run all tests from root
npm test
```

## Cleanup

```bash
cd cdk
npx cdk destroy --profile <your-aws-profile>
```

Note: DynamoDB table has `RETAIN` policy — delete it manually from the AWS console if needed.

## License

[MIT](LICENSE)
