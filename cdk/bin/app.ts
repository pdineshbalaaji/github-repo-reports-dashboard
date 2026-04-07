#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import { GitHubReportsStack } from '../lib/github-reports-stack';

const app = new cdk.App();

new GitHubReportsStack(app, 'GitHubReportsStack', {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION,
  },
});
