# Blanket Run

Blanket Run is a live ledger connecting collection points, shelters, and
volunteers to coordinate winter essentials.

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

## Amplify Hosting

The root `amplify.yml` builds the Vite app from `frontend/` and publishes
`frontend/dist`. In the Amplify Console, set `AMPLIFY_MONOREPO_APP_ROOT` to
`frontend`, then add these frontend build environment variables for each branch:

| Variable | Value |
| --- | --- |
| `VITE_API_URL` | The deployed API Gateway HTTP API base URL |
| `VITE_USER_POOL_ID` | Cognito user pool ID |
| `VITE_USER_POOL_CLIENT_ID` | Cognito public app client ID |
| `VITE_REGION` | `ap-south-1` |
| `VITE_USE_MOCK` | `false` |

These `VITE_*` values are included in browser assets; do not put secrets in
them. The API client sends the Cognito ID token as
`Authorization: Bearer <token>`. A 401 signs out the local session and returns
the user to the branded sign-in screen with a re-login notice; a 403 shows the
backend permission message or a role-specific fallback.

For React Router deep links, configure an Amplify Hosting rewrite with source
`</^[^.]+$/>`, target `/index.html`, and status `200 (Rewrite)`. It routes
extensionless app paths to the SPA without rewriting JavaScript, CSS, or image
assets.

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
`scripts/.env`, fill in the deployed table names and configuration, then run
from the repository root in PowerShell:

```powershell
node scripts/seed.mjs
node --env-file=scripts/.env scripts/audit.mjs
node scripts/reset-demo.mjs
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
mid-route fixture before reseeding. The race test requires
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

The race test sends 10 parallel claims and succeeds only when exactly one
returns HTTP 201 and the other nine return HTTP 409. `audit.mjs` scans the
configured request and delivery tables and checks the stock invariant for
every non-cancelled request. The scripts use the AWS SDK default credential
chain (or `AWS_PROFILE`) and do not print passwords or tokens.

`midroute-test.mjs` verifies that cancelling a request after a volunteer claims
it flags the delivery and adds a `DELIVERY_REVIEW_REQUIRED` feed event. It
needs a shelter login in `SHELTER_USERNAME`/`SHELTER_PASSWORD` or
`DEMO_SHELTER_USERNAME`/`DEMO_SHELTER_PASSWORD`, and
`MIDROUTE_TEST_CONFIRM=I_OWN_THIS_API`. The test cancels request `req-2001`
after resetting its test bundle, request, and prior deliveries. It leaves the
request cancelled and its delivery in review, so run it only with disposable
test data:

```powershell
node scripts/midroute-test.mjs
```

The script identity needs `dynamodb:BatchWriteItem` on the locations, bundles,
and requests tables for seeding. Reset additionally needs `dynamodb:Scan` and
`dynamodb:BatchWriteItem` on the deliveries table; audit needs `dynamodb:Scan`
on the requests and deliveries tables. Scope each permission to those table
ARNs.
