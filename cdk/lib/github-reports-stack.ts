import * as cdk from 'aws-cdk-lib';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as lambda from 'aws-cdk-lib/aws-lambda-nodejs';
import * as lambdaBase from 'aws-cdk-lib/aws-lambda';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { HttpUserPoolAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as cloudwatchActions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as snsSubscriptions from 'aws-cdk-lib/aws-sns-subscriptions';
import * as iam from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';
import * as path from 'path';

export class GitHubReportsStack extends cdk.Stack {
  public readonly table: dynamodb.Table;

  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // ─── DynamoDB Table (Task 7.1) ───
    this.table = new dynamodb.Table(this, 'GitHubReportsTable', {
      tableName: 'GitHubReportsTable',
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'ttl',
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    // ─── S3 Bucket + CloudFront (Task 7.6) ───
    // Define these early so we can reference the CloudFront domain in Cognito and API Gateway CORS
    const siteBucket = new s3.Bucket(this, 'SiteBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    const distribution = new cloudfront.Distribution(this, 'SiteDistribution', {
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      },
      defaultRootObject: 'index.html',
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
      errorResponses: [
        {
          httpStatus: 403,
          responseHttpStatus: 200,
          responsePagePath: '/index.html',
          ttl: cdk.Duration.seconds(60),
        },
        {
          httpStatus: 404,
          responseHttpStatus: 200,
          responsePagePath: '/index.html',
          ttl: cdk.Duration.seconds(60),
        },
      ],
    });

    const cloudfrontDomain = `https://${distribution.distributionDomainName}`;

    // ─── Cognito User Pool (Task 7.2) ───
    const userPool = new cognito.UserPool(this, 'UserPool', {
      userPoolName: 'github-reports-user-pool',
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      autoVerify: { email: true },
      standardAttributes: {
        email: { required: true, mutable: true },
      },
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    const userPoolClient = new cognito.UserPoolClient(this, 'UserPoolClient', {
      userPool,
      generateSecret: false,
      oAuth: {
        flows: {
          authorizationCodeGrant: true,
          implicitCodeGrant: false,
        },
        scopes: [cognito.OAuthScope.OPENID, cognito.OAuthScope.EMAIL, cognito.OAuthScope.PROFILE],
        callbackUrls: [cloudfrontDomain],
        logoutUrls: [cloudfrontDomain],
      },
      supportedIdentityProviders: [cognito.UserPoolClientIdentityProvider.COGNITO],
    });

    const userPoolDomain = userPool.addDomain('UserPoolDomain', {
      cognitoDomain: {
        domainPrefix: `github-reports-${cdk.Aws.ACCOUNT_ID}`,
      },
    });

    new cognito.CfnUserPoolGroup(this, 'AdminGroup', {
      userPoolId: userPool.userPoolId,
      groupName: 'admin',
      description: 'Administrators with full access',
    });

    new cognito.CfnUserPoolGroup(this, 'ViewerGroup', {
      userPoolId: userPool.userPoolId,
      groupName: 'viewer',
      description: 'Read-only viewers',
    });

    // ─── Lambda Functions (Task 7.3) ───
    const ingestionLambda = new lambda.NodejsFunction(this, 'IngestionLambda', {
      functionName: 'github-reports-ingestion',
      entry: path.join(__dirname, '../../backend/ingestion-handler/index.ts'),
      handler: 'handler',
      runtime: lambdaBase.Runtime.NODEJS_20_X,
      memorySize: 256,
      timeout: cdk.Duration.seconds(300),
      environment: {
        TABLE_NAME: this.table.tableName,
      },
      bundling: {
        minify: true,
        sourceMap: true,
      },
    });

    const apiLambda = new lambda.NodejsFunction(this, 'ApiLambda', {
      functionName: 'github-reports-api',
      entry: path.join(__dirname, '../../backend/api-handler/index.ts'),
      handler: 'handler',
      runtime: lambdaBase.Runtime.NODEJS_20_X,
      memorySize: 128,
      timeout: cdk.Duration.seconds(30),
      environment: {
        TABLE_NAME: this.table.tableName,
        INGESTION_FUNCTION_NAME: ingestionLambda.functionName,
      },
      bundling: {
        minify: true,
        sourceMap: true,
      },
    });

    // ─── API Gateway HTTP API (Task 7.4) ───
    const cognitoAuthorizer = new HttpUserPoolAuthorizer(
      'CognitoAuthorizer',
      userPool,
      { userPoolClients: [userPoolClient] },
    );

    const httpApi = new apigwv2.HttpApi(this, 'HttpApi', {
      apiName: 'github-reports-api',
      corsPreflight: {
        allowOrigins: [cloudfrontDomain],
        allowHeaders: ['Authorization', 'Content-Type'],
        allowMethods: [
          apigwv2.CorsHttpMethod.GET,
          apigwv2.CorsHttpMethod.POST,
          apigwv2.CorsHttpMethod.PUT,
          apigwv2.CorsHttpMethod.DELETE,
          apigwv2.CorsHttpMethod.OPTIONS,
        ],
        maxAge: cdk.Duration.seconds(86400),
      },
      defaultAuthorizer: cognitoAuthorizer,
    });

    const apiIntegration = new HttpLambdaIntegration('ApiIntegration', apiLambda);

    // Explicit route definitions for all endpoints
    const routes: { path: string; methods: apigwv2.HttpMethod[] }[] = [
      { path: '/repos', methods: [apigwv2.HttpMethod.POST] },
      { path: '/repos', methods: [apigwv2.HttpMethod.GET] },
      { path: '/repos/{owner}/{repo}', methods: [apigwv2.HttpMethod.PUT] },
      { path: '/repos/{owner}/{repo}', methods: [apigwv2.HttpMethod.DELETE] },
      { path: '/repos/{owner}/{repo}/refresh', methods: [apigwv2.HttpMethod.POST] },
      { path: '/repos/refresh-all', methods: [apigwv2.HttpMethod.POST] },
      { path: '/traffic/views', methods: [apigwv2.HttpMethod.GET] },
      { path: '/traffic/clones', methods: [apigwv2.HttpMethod.GET] },
      { path: '/traffic/referrers', methods: [apigwv2.HttpMethod.GET] },
      { path: '/traffic/paths', methods: [apigwv2.HttpMethod.GET] },
      { path: '/stats/commits', methods: [apigwv2.HttpMethod.GET] },
      { path: '/stats/code-frequency', methods: [apigwv2.HttpMethod.GET] },
      { path: '/stats/contributors', methods: [apigwv2.HttpMethod.GET] },
      { path: '/summary', methods: [apigwv2.HttpMethod.GET] },
      { path: '/repos/{owner}/{repo}/issues', methods: [apigwv2.HttpMethod.GET] },
    ];

    for (const route of routes) {
      httpApi.addRoutes({
        path: route.path,
        methods: route.methods,
        integration: apiIntegration,
      });
    }

    // ─── EventBridge Rule (Task 7.5) ───
    new events.Rule(this, 'IngestionSchedule', {
      ruleName: 'github-reports-ingestion-schedule',
      schedule: events.Schedule.rate(cdk.Duration.days(13)),
      targets: [
        new targets.LambdaFunction(ingestionLambda, {
          event: events.RuleTargetInput.fromObject({ type: 'scheduled' }),
        }),
      ],
    });

    // ─── S3 BucketDeployment (Task 7.6 continued) ───
    // Deploy all SPA assets with CloudFront invalidation.
    // index.html gets short cache (max-age=60); Vite content-hashed assets are
    // cache-busted by filename, so a short default TTL is safe and simple.
    new s3deploy.BucketDeployment(this, 'DeploySite', {
      sources: [s3deploy.Source.asset(path.join(__dirname, '../../frontend/dist'))],
      destinationBucket: siteBucket,
      distribution,
      distributionPaths: ['/*'],
      cacheControl: [
        s3deploy.CacheControl.fromString('max-age=60'),
      ],
    });

    // ─── Monitoring (Task 7.7) ───
    const alertEmail = this.node.tryGetContext('alertEmail');

    const alertsTopic = new sns.Topic(this, 'AlertsTopic', {
      topicName: 'github-reports-alerts',
    });

    if (alertEmail) {
      alertsTopic.addSubscription(
        new snsSubscriptions.EmailSubscription(alertEmail),
      );
    }

    // Ingestion Lambda errors: ≥1 error in a day
    const ingestionErrorAlarm = new cloudwatch.Alarm(this, 'IngestionErrorAlarm', {
      alarmName: 'github-reports-ingestion-errors',
      metric: ingestionLambda.metricErrors({
        period: cdk.Duration.days(1),
        statistic: 'Sum',
      }),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });
    ingestionErrorAlarm.addAlarmAction(new cloudwatchActions.SnsAction(alertsTopic));

    // Ingestion Lambda duration: ≥270,000ms (90% of 300s timeout)
    const ingestionDurationAlarm = new cloudwatch.Alarm(this, 'IngestionDurationAlarm', {
      alarmName: 'github-reports-ingestion-duration',
      metric: ingestionLambda.metricDuration({
        period: cdk.Duration.days(1),
        statistic: 'Maximum',
      }),
      threshold: 270000,
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });
    ingestionDurationAlarm.addAlarmAction(new cloudwatchActions.SnsAction(alertsTopic));

    // API Lambda errors: ≥5 errors in 5 minutes
    const apiErrorAlarm = new cloudwatch.Alarm(this, 'ApiErrorAlarm', {
      alarmName: 'github-reports-api-errors',
      metric: apiLambda.metricErrors({
        period: cdk.Duration.minutes(5),
        statistic: 'Sum',
      }),
      threshold: 5,
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });
    apiErrorAlarm.addAlarmAction(new cloudwatchActions.SnsAction(alertsTopic));

    // ─── IAM Permissions (Task 7.8) ───
    // DynamoDB read/write for both Lambdas
    this.table.grantReadWriteData(apiLambda);
    this.table.grantReadWriteData(ingestionLambda);

    // Secrets Manager read access scoped to both Lambdas
    const secretsReadPolicy = new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: [
        'secretsmanager:GetSecretValue',
        'secretsmanager:DescribeSecret',
        'secretsmanager:CreateSecret',
        'secretsmanager:PutSecretValue',
        'secretsmanager:UpdateSecret',
        'secretsmanager:DeleteSecret',
      ],
      resources: [
        `arn:aws:secretsmanager:${cdk.Aws.REGION}:${cdk.Aws.ACCOUNT_ID}:secret:github-reports/*`,
      ],
    });
    apiLambda.addToRolePolicy(secretsReadPolicy);
    ingestionLambda.addToRolePolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: [
          'secretsmanager:GetSecretValue',
          'secretsmanager:DescribeSecret',
        ],
        resources: [
          `arn:aws:secretsmanager:${cdk.Aws.REGION}:${cdk.Aws.ACCOUNT_ID}:secret:github-reports/*`,
        ],
      }),
    );

    // Ingestion Lambda invoke permission for API Lambda
    ingestionLambda.grantInvoke(apiLambda);

    // ─── Stack Outputs ───
    new cdk.CfnOutput(this, 'CloudFrontUrl', {
      value: cloudfrontDomain,
      description: 'CloudFront distribution URL',
    });

    new cdk.CfnOutput(this, 'ApiUrl', {
      value: httpApi.apiEndpoint,
      description: 'API Gateway endpoint URL',
    });

    new cdk.CfnOutput(this, 'UserPoolId', {
      value: userPool.userPoolId,
      description: 'Cognito User Pool ID',
    });

    new cdk.CfnOutput(this, 'UserPoolClientId', {
      value: userPoolClient.userPoolClientId,
      description: 'Cognito User Pool Client ID',
    });

    new cdk.CfnOutput(this, 'UserPoolDomainUrl', {
      value: `https://${userPoolDomain.domainName}.auth.${cdk.Aws.REGION}.amazoncognito.com`,
      description: 'Cognito Hosted UI domain',
    });
  }
}
