# Quibble in the AWS Console

Screenshots of Quibble running on AWS. Each orange number on a picture matches the numbered explanation below it.

Private details are replaced: `123456789012` is a made-up account number, and the API, app and subscription IDs are stand-ins. Do the same before you share a screenshot of your own account.

- [Everything one deploy created](#everything-one-deploy-created)
- [Six functions run the whole game](#six-functions-run-the-whole-game)
- [WebSocket routes](#websocket-routes)
- [Nine tables, each with its own key](#nine-tables-each-with-its-own-key)
- [A bucket that is a website](#a-bucket-that-is-a-website)
- [Jobs that run on a timer](#jobs-that-run-on-a-timer)

## Everything one deploy created

**Where:** CloudFormation > Stacks > quibble > Resources

One template made all 71 of these resources. Deleting the stack removes them together.

![Resources tab of the quibble CloudFormation stack, listing 71 resources with logical ID, type and status.](stack-resources.webp)

1. **Logical ID**: The name used in `template.yaml`. Search the template for it to find the code behind a row.
2. **Type**: What it is: `AWS::DynamoDB::Table` is a table, `AWS::SNS::Topic` is an alerts topic.
3. **Status**: `CREATE_COMPLETE` or `UPDATE_COMPLETE` is good. If a deploy fails, look here or in the **Events** tab first.

## Six functions run the whole game

**Where:** Lambda > Functions

The descriptions come from the template. Writing them makes a list like this readable months later.

![Lambda function list filtered by quibble, showing six Node.js 22 functions with descriptions.](lambda-list.webp)

1. **WsConnectFunction**: Runs when a player connects: checks who they are and saves the connection.
2. **WsMessageFunction**: Runs for each game message: create, join, start, answer.
3. **game-timer**: Waits for a question to end, then moves the game on.

## WebSocket routes

**Where:** API Gateway > APIs > quibble-ws > Routes

A WebSocket stays open, like a phone call. So its routes are about the call itself, not about URLs.

![Routes of the quibble-ws WebSocket API: $connect, $default and $disconnect.](ws-routes.webp)

1. **$connect**: The call starts. This route can refuse it.
2. **$default**: Any message that has no route of its own. Quibble sends every game action through here.
3. **$disconnect**: The call ends, and the player is marked offline.

## Nine tables, each with its own key

**Where:** DynamoDB > Tables

The rows starting with `quibble-` belong to this project. The others belong to other projects in the same account.

![DynamoDB table list showing the nine quibble tables with their partition and sort keys, next to tables of the other projects.](ddb-tables.webp)

1. **GamePlayTable**: The busiest table: live game state and answers.
2. **Partition key**: Decides where an item is stored. `(S)` means the key is a string.
3. **Sort key**: Orders items that share a partition key. A dash means the table does not need one.

## A bucket that is a website

**Where:** S3 > Buckets > quibble-frontendbucket-... > Properties > Static website hosting

This is the last section of the **Properties** tab, so scroll to the bottom. The bucket is public on purpose: it only holds web pages.

![Static website hosting section of the Quibble frontend bucket, enabled, with a bucket website endpoint.](s3-website.webp)

1. **Hosting type**: The bucket serves the files itself. The other option redirects visitors to another address.
2. **Bucket website endpoint**: The website address AWS gives you. It is `http` only: S3 website endpoints do not support HTTPS.

## Jobs that run on a timer

**Where:** Amazon EventBridge > Scheduler > Scheduled rules (legacy)

AWS has moved scheduled rules to their own page and labels them "legacy". Click a rule to see how often it runs.

![EventBridge scheduled rules list with two quibble rules marked, both enabled.](schedules.webp)

1. **GameTimerFunctionSweep**: Every 2 minutes, closes games that everyone has left.
2. **MonitorFunctionHealthCheck**: Every minute, checks that the website, the API and the WebSocket still answer.
