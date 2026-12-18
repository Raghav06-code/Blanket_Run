# Blanket Run

Blanket Run is a winter donation-matching ledger connecting volunteers,
collection-point hosts, and shelter coordinators so blankets and jackets get
to people who need them.

## Problem and users

Winter donations are often difficult to coordinate across collection points,
shelters, and volunteer drivers. Blanket Run gives each group a shared view of
available bundles, open needs, and deliveries in progress:

- **Volunteers** claim a bundle and deliver it to a shelter.
- **Collection-point hosts** at schools, homes, and community hubs publish
  bundles of blankets or jackets.
- **Shelter coordinators** publish and update requests as needs change.

The two key coordination problems are preventing two volunteers from claiming
the same bundle at once, and handling a shelter changing or cancelling a
request after a volunteer is already en route.

## Architecture

See the system diagram at [docs/architecture.png](./docs/architecture.png).

```text
React/Vite SPA on Amplify Hosting
  -> API Gateway HTTP API (Cognito JWT authorizer)
  -> Lambda: br-api
  -> DynamoDB: br-locations, br-bundles, br-requests, br-deliveries, br-events

DynamoDB Streams (br-requests, NEW_AND_OLD_IMAGES)
  -> Lambda: br-on-request-change
  -> SNS email alerts + DynamoDB feed events

EventBridge schedule (rate(5 minutes))
  -> Lambda: br-expire-claims
```

### AWS services

| Service | Purpose |
| --- | --- |
| AWS Amplify Hosting | Hosts the React/Vite single-page app and builds it from the `frontend/` monorepo app root. |
| Amazon Cognito | Authenticates users and supplies group claims for volunteer, host, shelter, and admin roles. |
| Amazon API Gateway | Exposes the HTTP API, validates JWTs with a Cognito authorizer, and handles browser CORS. |
| AWS Lambda | Runs the Node.js API (`br-api`), the DynamoDB Streams request-change worker, and the scheduled claim-expiry worker. |
| Amazon DynamoDB | Stores the live ledger; conditional writes and transactions protect stock, and Streams trigger request-change handling. |
| Amazon EventBridge | Invokes `br-expire-claims` on a five-minute schedule to release expired claims. |
| Amazon SNS | Sends email notifications when an active delivery needs review after a request changes. |
| Amazon CloudWatch | Collects Lambda logs and operational metrics for debugging and monitoring. |
| AWS IAM | Grants each Lambda only the table, stream, topic, and logging permissions it needs. |

## Data model and stock invariant

The ledger uses five DynamoDB tables:

- `br-locations` — collection points and shelters, including their map
  coordinates and contact details.
- `br-bundles` — blanket or jacket bundles, their quantity, collection point,
  claim status, and claim expiry.
- `br-requests` — shelter needs, including open, reserved, and delivered
  quantities, urgency, status, and version.
- `br-deliveries` — the volunteer, bundle, request, quantity, and delivery
  status for each claim.
- `br-events` — the shared activity feed.

For every open request, the stock invariant is:

```text
qtyNeeded = qtyOpen + activeDeliveries + qtyDelivered
```

Here, active deliveries are deliveries with status `CLAIMED` or `PICKED_UP`.
The invariant is checked by `scripts/audit.mjs`, which audits non-cancelled
requests.

## How the two hard problems are solved

### Preventing double claims

`POST /deliveries` uses DynamoDB `TransactWriteItems`. The transaction checks
that the bundle is still available and its quantity has not changed, that the
request is open with enough `qtyOpen`, and that its version still matches the
version read by the API. Transaction conflicts are retried with bounded
backoff. One volunteer receives `201 Created`; competing claims receive
`409 Conflict`.

### Handling a request change mid-route

Shelter updates use an expected `version` on `PATCH /requests/{id}` to reject
stale edits. A `MODIFY` record from the `br-requests` DynamoDB Stream invokes
`br-on-request-change`. For significant changes such as a cancellation, the
worker marks active deliveries with `needsReview: true` and a `reviewReason`,
writes a `DELIVERY_REVIEW_REQUIRED` event to the feed, and publishes an SNS
email alert. The volunteer can review the delivery and redirect it to another
open request.

## Live app and demo accounts

- **Live app:** [https://blanket-run-iym3os.amplify.app](https://blanket-run-iym3os.amplify.app)
- **AWS Region:** `ap-south-1`
- **Cognito User Pool ID:** `ap-south-1_N8YNG5m3g`
- **Cognito App Client ID:** `4ns2p35pa96hidaisl2126dk76`

Demo sign-ins (shared demo password):

| Role | Username | Password |
| --- | --- | --- |
| Volunteer 1 | `asha@example.com` | `Winter@2026Demo` |
| Volunteer 2 | `ravi@example.com` | `Winter@2026Demo` |
| Admin | `admin@example.com` | `Winter@2026Demo` |
| Shelter (Royapuram) | `shelter-royapuram@example.com` | `Winter@2026Demo` |
| Host (Anna Nagar) | `host-anna-nagar@example.com` (if provisioned) | `Winter@2026Demo` |

If the Anna Nagar host account is not provisioned, sign in as the admin to
manage collection points.

## Run the frontend

```powershell
cd frontend
npm install
npm run dev
```

Vite prints the local URL when the development server starts. For Cognito and
the live API, copy `frontend/.env.example` to `frontend/.env.local` and set
the API and user-pool values. For local UI work without AWS credentials, set
`VITE_USE_MOCK=true`; this enables seeded in-memory data and the two
development-only handoff simulations.

From `frontend/`, run `npm run build` for a production build, `npm run lint`
for linting, or `npm test` for the mock handoff and stock-invariant checks.

## QR check-in

Collection-point hosts can print an individual bundle label or print all
labels from the Host desk. Labels include an 8 × 6 cm QR code with a
same-origin `/checkin?b=<bundleId>` link and the readable bundle details.
Volunteers can scan the label from a CLAIMED run in My Runs, confirm the
pickup, or enter the printed bundle ID if camera access is unavailable.
Camera scanning requires HTTPS in production; `localhost` works for
development. QR codes contain only the app URL and bundle ID, never secrets.

## Amplify Hosting

The root `amplify.yml` builds the Vite app from `frontend/` and publishes
`frontend/dist`. In the Amplify Console, set `AMPLIFY_MONOREPO_APP_ROOT` to
`frontend`, then add these frontend build environment variables for each branch:

| Variable | Value |
| --- | --- |
| `VITE_API_URL` | The deployed API Gateway HTTP API base URL |
| `VITE_USER_POOL_ID` | `ap-south-1_N8YNG5m3g` |
| `VITE_USER_POOL_CLIENT_ID` | `4ns2p35pa96hidaisl2126dk76` |
| `VITE_REGION` | `ap-south-1` |
| `VITE_USE_MOCK` | `false` |

These `VITE_*` values are included in browser assets; do not put secrets in
them. The API client sends the Cognito ID token as
`Authorization: Bearer <token>`. A 401 signs out the local session and returns
the user to the branded sign-in screen with a re-login notice; a 403 shows the
backend permission message or a role-specific fallback.

For React Router deep links, configure an Amplify Hosting rewrite with source
`</^[^.]+$/>`, target `/index.html`, and status `200 (Rewrite)`. This is
optional if users only open the app root, but needed for direct navigation or
refreshes on client-side routes. It routes extensionless app paths to the SPA
without rewriting JavaScript, CSS, or image assets.

For the API Gateway HTTP API CORS configuration, allow the exact Amplify
branch origin(s) and any custom domain, plus `http://localhost:5173` for local
development. Allow methods `GET`, `POST`, `PATCH`, and `OPTIONS`; allow headers
`Authorization` and `Content-Type`. Cookies are not used, so leave
`Allow-Credentials` disabled. API Gateway handles preflight requests when CORS
is configured there.

## Backend functions

`backend/api` implements the authenticated HTTP API routes documented in
[backend/api/README.md](./backend/api/README.md). The `on-request-change`
stream handler flags active deliveries for review when a shelter makes a
significant request change; `expire-claims` releases expired volunteer holds
on an EventBridge schedule every five minutes. Enable `NEW_AND_OLD_IMAGES` on
the `br-requests` stream and set `TOPIC_ARN` for the review notifications.
Package a function for console upload from the repository root:

```bash
bash scripts/package-lambda.sh api
```

Use `on-request-change` or `expire-claims` in place of `api` to package those
functions. Run the command from Git Bash or WSL with `zip` installed; the
archive is written to `dist/<function-name>.zip`.

### Background Lambda IAM permissions

Grant these data-plane actions to each function's execution role, scoped to the
named table, index, topic, or stream ARN. DynamoDB transactions use the
underlying `dynamodb:UpdateItem` and `dynamodb:PutItem` permissions; there is no
`dynamodb:TransactWriteItems` IAM action. The Lambda service also needs the
standard CloudWatch Logs permissions `logs:CreateLogGroup`,
`logs:CreateLogStream`, and `logs:PutLogEvents` scoped to that function's log
group. If the log group is pre-created, `logs:CreateLogGroup` can be omitted.
Use `arn:aws:logs:${AWS_REGION}:${AWS_ACCOUNT_ID}:log-group:/aws/lambda/<function-name>:*`
for the log-group resource.

| Function | Actions | Resource scope |
| --- | --- | --- |
| `on-request-change` | `dynamodb:DescribeStream`, `dynamodb:GetRecords`, `dynamodb:GetShardIterator`, `dynamodb:ListStreams` | `arn:aws:dynamodb:${AWS_REGION}:${AWS_ACCOUNT_ID}:table/${REQUESTS_TABLE}/stream/*` |
| `on-request-change` | `dynamodb:Query` | `arn:aws:dynamodb:${AWS_REGION}:${AWS_ACCOUNT_ID}:table/${DELIVERIES_TABLE}/index/byRequest` |
| `on-request-change` | `dynamodb:UpdateItem`, `dynamodb:PutItem` | `arn:aws:dynamodb:${AWS_REGION}:${AWS_ACCOUNT_ID}:table/${DELIVERIES_TABLE}` and `arn:aws:dynamodb:${AWS_REGION}:${AWS_ACCOUNT_ID}:table/${EVENTS_TABLE}`, respectively |
| `on-request-change` | `sns:Publish` | The exact ARN configured in `TOPIC_ARN` |
| `expire-claims` | `dynamodb:Scan` | `arn:aws:dynamodb:${AWS_REGION}:${AWS_ACCOUNT_ID}:table/${DELIVERIES_TABLE}` |
| `expire-claims` | `dynamodb:UpdateItem` | `arn:aws:dynamodb:${AWS_REGION}:${AWS_ACCOUNT_ID}:table/${DELIVERIES_TABLE}`, `arn:aws:dynamodb:${AWS_REGION}:${AWS_ACCOUNT_ID}:table/${BUNDLES_TABLE}`, and `arn:aws:dynamodb:${AWS_REGION}:${AWS_ACCOUNT_ID}:table/${REQUESTS_TABLE}` |

Replace the example table names with the deployed table names. The Stream
actions are for the Lambda event source mapping's poller; `on-request-change`
also needs the data-plane actions listed above.

Set `DELIVERIES_TABLE`, `EVENTS_TABLE`, and `TOPIC_ARN` on `on-request-change`.
Set `DELIVERIES_TABLE`, `BUNDLES_TABLE`, and `REQUESTS_TABLE` on `expire-claims`.

The EventBridge schedule needs a Lambda resource-policy permission allowing
`events.amazonaws.com` to invoke the `expire-claims` function, scoped to the
specific schedule ARN. This `lambda:InvokeFunction` permission belongs on the
function resource policy, not on its execution role.

## Demo operations

The Node.js scripts in `scripts/` seed and verify demo data, reset only the
deterministic demo records, and exercise the concurrent-claim API behavior.
They require Node.js 20.6 or newer. Copy `scripts/.env.example` to
`scripts/.env`, fill in the AWS profile/region, deployed table names, API URL,
Cognito app client ID, and test account credentials, then run from the
repository root in PowerShell:

```powershell
Copy-Item scripts/.env.example scripts/.env
node scripts/seed.mjs
node --env-file=scripts/.env scripts/audit.mjs
node scripts/reset-demo.mjs
node scripts/race-test.mjs
node scripts/midroute-test.mjs
```

`seed.mjs` loads `scripts/.env` directly and gives its values precedence over
shell variables. `reset-demo.mjs` also loads that file directly; set
`DEMO_RESET_CONFIRM=YES` in the file or in the shell environment.

`DEMO_LOCATIONS_JSON` must be a JSON array containing four real
`COLLECTION_POINT` and four `SHELTER` entries, each with an `area`, `lat`, and
`lng`. Provide neighborhood names and coordinates for your city; the scripts
do not guess them. The first collection-point entry keeps ID
`loc-cp-anna-nagar`, and the first shelter entry keeps ID
`loc-sh-royapuram`; set their areas and coordinates to match those existing
Cognito location assignments. The seed includes 12 bundles, six requests, and
the tight case: one 10-blanket bundle and two shelters each needing exactly 10.

The reset script requires `DEMO_RESET_CONFIRM=YES` and removes deliveries
referencing deterministic `demo-` records and the `bnd-test-1`/`req-2001`
mid-route fixture before reseeding. Run it before recording a demo, followed by
`audit.mjs`, and record only if both complete cleanly. The race test requires
`RACE_TEST_CONFIRM=I_OWN_THIS_API`, two Cognito volunteer
accounts, an API URL, and the demo bundle/request IDs. Run it only against an
API and test accounts you control:

```powershell
node scripts/race-test.mjs
```

`race-test.mjs` loads `scripts/.env` itself (independent of the current
directory), strips CR characters, outer whitespace, and wrapping quotes, and
uses file values in preference to shell variables. It sends `USERNAME` and
`PASSWORD` from that normalized file data in a Cognito `InitiateAuth` request
using `USER_PASSWORD_AUTH`. It prints the client ID, usernames, and passwords'
lengths only, never their values.

The race test sends 20 parallel claims by default and succeeds only when
exactly one returns HTTP 201 and the other 19 return HTTP 409. Set
`RACE_CONCURRENCY` to override the request count. The current Lambda
concurrency quota is 400. `audit.mjs` scans the configured request and
delivery tables and checks the stock invariant for every non-cancelled
request. The scripts use the AWS SDK default credential chain (or
`AWS_PROFILE`) and do not print passwords or tokens.

`midroute-test.mjs` verifies that cancelling a request after a volunteer claims
it flags the delivery and adds a `DELIVERY_REVIEW_REQUIRED` feed event. It
needs a shelter login in `SHELTER_USERNAME`/`SHELTER_PASSWORD` or
`DEMO_SHELTER_USERNAME`/`DEMO_SHELTER_PASSWORD`, and
`MIDROUTE_TEST_CONFIRM=I_OWN_THIS_API`. The test resets its `bnd-test-1` and
`req-2001` fixtures and prior deliveries, then cancels the request. It leaves
the request cancelled and its delivery in review, so run it only with
disposable test data:

```powershell
node scripts/midroute-test.mjs
```

The script identity needs `dynamodb:BatchWriteItem` on the locations, bundles,
and requests tables for seeding. Reset additionally needs `dynamodb:Scan` and
`dynamodb:BatchWriteItem` on the deliveries table; audit needs `dynamodb:Scan`
on the requests and deliveries tables. Scope each permission to those table
ARNs.

## Limitations and next steps

- The race test defaults to 20 simultaneous requests against the current
  Lambda concurrency quota of 400; `RACE_CONCURRENCY` can adjust the batch.
- Configure the Amplify SPA rewrite if deep links or route refreshes need to
  work; see [Amplify Hosting](#amplify-hosting).
- Optional stretch work: Amazon Location Service for managed maps/geocoding,
  and Amazon Bedrock for assistance with donation or delivery coordination.
  Neither is required for the current app.

## AI tools used

GitHub Copilot in VS Code was used for code assistance, debugging, and
documentation. Product design, testing, and review were done by the team.
