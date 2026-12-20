# Blanket Run

## Judges: start here

- **Live app:** https://blanket-run-iym3os.amplify.app
- **Demo video:** <YouTube link>
- **Demo logins** (password for all: `Winter@2026Demo`):
  - Volunteer: `asha@example.com`
  - Host (Anna Nagar): `host-anna-nagar@example.com`
  - Shelter (Royapuram): `shelter-royapuram@example.com`
  - Admin: `admin@example.com`
- **Proof of hard problems:**
  - 20-way race: `node scripts/race-test.mjs` → 1×201 + 19×409; `node scripts/audit.mjs` → 0 violations
  - Mid-route change: `node scripts/midroute-test.mjs` → `needsReview` + SNS + Redirect
- **Architecture:** ![Architecture](docs/architecture.png)

> The app has no destructive or bulk-delete API endpoint; demo data is reset locally with `scripts/reset-demo.mjs` before submission.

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

![Blanket Run AWS architecture](docs/architecture.png)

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
| Amazon Cognito | Authenticates users and supplies the `volunteers`, `hosts`, `shelters`, and `admins` groups plus `custom:locationId`. |
| Amazon API Gateway | Exposes an HTTP API with a JWT authorizer using the Cognito issuer and app-client audience; CORS allows localhost and the Amplify app, with an unauthenticated `OPTIONS /{proxy+}` route for preflight. |
| AWS Lambda | Runs `br-api` (Node.js routing, atomic claims, delivery actions, and QR check-in), `br-on-request-change` (stream worker), and `br-expire-claims` (scheduled worker). |
| Amazon DynamoDB | Stores five on-demand tables; GSIs support ledger views, conditional transactions protect stock, and the requests stream triggers change handling. |
| Amazon EventBridge | The `br-expire-claims-5min` rule runs at `rate(5 minutes)` to release expired claims. |
| Amazon SNS | The `br-alerts` topic publishes email alerts when an active delivery needs review (`arn:aws:sns:ap-south-1:202777634215:br-alerts`). |
| Amazon CloudWatch | Collects Lambda logs for monitoring and troubleshooting. |
| AWS IAM | The least-privilege `br-lambda-role` grants the Lambda functions only their required data, stream, SNS, and logging actions. |

## Data model and stock invariant

The ledger uses five DynamoDB tables:

- `br-locations` — partition key `locationId`; collection-point or shelter
  type, name, area, coordinates, and contact.
- `br-bundles` — partition key `bundleId`; collection point, item type,
  quantity, status, claimant, expiry, and version. GSI `byPoint` uses
  `collectionPointId` / `createdAt`; `byStatus` uses `status` / `createdAt`.
- `br-requests` — partition key `requestId`; shelter, item type, needed/open/
  delivered quantities, urgency, status, and version. GSI `byShelter` uses
  `shelterId` / `updatedAt`; `byStatus` uses `status` / `createdAt`.
  DynamoDB Streams use `NEW_AND_OLD_IMAGES`.
- `br-deliveries` — partition key `deliveryId`; bundle, request, volunteer,
  quantity, status, review details, and claim expiry. GSI `byVolunteer` uses
  `volunteerId` / `createdAt`; `byRequest` uses `requestId` / `createdAt`.
- `br-events` — partition key `feed` (the constant `GLOBAL`) and sort key
  `ts`; stores activity type, message, and actor.

For every open request, the stock invariant is:

```text
qtyNeeded = qtyOpen + activeDeliveries + qtyDelivered
```

Here, active deliveries are deliveries with status `CLAIMED` or `PICKED_UP`.
The invariant is checked by `scripts/audit.mjs`, which audits non-cancelled
requests and should report `0 violations`.

## How the two hard problems are solved

### Preventing double claims

`POST /deliveries` uses DynamoDB `TransactWriteItems`. The transaction checks
that the bundle is still `AVAILABLE` and its quantity has not changed, and
that the request is `OPEN`, has `qtyOpen >= qty`, and
`version = :rv`. Transaction conflicts are retried with bounded backoff. A verified
20-way race returns exactly one `201 Created` and nineteen `409 Conflict`
responses; `scripts/audit.mjs` reported zero violations before and after.

### Handling a request change mid-route

Shelter updates use an expected `version` on `PATCH /requests/{id}` to reject
stale edits. A `MODIFY` record from the `br-requests` DynamoDB Stream invokes
`br-on-request-change`. The worker flags active deliveries with
`needsReview: true` and a `reviewReason`, writes a
`DELIVERY_REVIEW_REQUIRED` feed event, and publishes an SNS email alert. The
volunteer sees a Needs review banner and can redirect the delivery to another
open request.

### Expiring abandoned claims

The EventBridge rule `br-expire-claims-5min` invokes `br-expire-claims` every
five minutes to release expired holds.

## Live app and demo accounts

- **Live app:** [https://blanket-run-iym3os.amplify.app](https://blanket-run-iym3os.amplify.app)
- **AWS Region:** `ap-south-1` (Mumbai)
- **Cognito User Pool ID:** `ap-south-1_N8YNG5m3g`
- **Cognito App Client ID:** `4ns2p35pa96hidaisl2126dk76` (public client; no client secret)

Demo sign-ins (shared demo password):

| Role | Username | Password |
| --- | --- | --- |
| Volunteer 1 | `asha@example.com` | `Winter@2026Demo` |
| Volunteer 2 | `ravi@example.com` | `Winter@2026Demo` |
| Host (Anna Nagar) | `host-anna-nagar@example.com` | `Winter@2026Demo` |
| Shelter (Royapuram) | `meena@example.com` or `shelter-royapuram@example.com` | `Winter@2026Demo` |
| Admin | `admin@example.com` | `Winter@2026Demo` |
| Admin and shelter (Royapuram) | `charunethra1@gmail.com` | `Winter@2026Demo` |

The latter account belongs to both `admins` and `shelters` and has
`custom:locationId=loc-sh-royapuram`.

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

Collection-point hosts use **Print label** on a bundle or **Print all labels**
from the Host desk. Printable labels are about 8 × 6 cm and include a QR code,
readable bundle ID, item type, quantity, collection point, and “Scan at
pickup”. The QR encodes
`https://blanket-run-iym3os.amplify.app/checkin?b=<bundleId>`. It contains no
secrets.

Volunteers use **Scan to pick up** in My Runs to open the in-app camera
scanner, or enter the printed bundle ID manually if there is no camera or
permission is denied. A phone's native camera can open the same
`/checkin?b=<bundleId>` deep link directly. Camera scanning requires HTTPS;
`localhost` works for development.

`POST /checkin` is restricted to volunteers and admins. It returns
`NO_ACTIVE_CLAIM` (404) for an unclaimed, missing, or another volunteer's
bundle so those cases are indistinguishable. A repeated scan by the owning
volunteer is idempotent and returns `alreadyCheckedIn: true`. Check-in is
blocked with `NEEDS_REVIEW` or `CLAIM_EXPIRED` (409) when applicable; a
concurrent state change returns `STATE_CHANGED` (409). A missing bundle ID
returns `BUNDLE_ID_REQUIRED` (400). On success, the delivery gets `pickedUpAt`
and `checkedInVia: "QR"`, and a feed event is written. Check-in does not
modify `qtyOpen` or `qtyDelivered`.

Stable error codes are `BUNDLE_ID_REQUIRED`, `NO_ACTIVE_CLAIM`,
`NEEDS_REVIEW`, `CLAIM_EXPIRED`, and `STATE_CHANGED`. QR codes are not
credentials: security depends on the signed-in volunteer owning the claim.

## Host and Admin experience

The Host desk lists Bundle IDs and status, shows a friendly claimant label
(email when available, otherwise a short volunteer ID), safely formats
timestamps, and provides All, Available, Claimed, Picked Up, and Delivered
filters with counts. Adding a bundle validates a positive integer quantity
and shows a success toast with its ID.

Admins without `custom:locationId` can select a collection point in the Host
desk and label printing, or select a shelter in the Shelter desk. Admins can
review the network summary (locations, available bundles, open requests,
active deliveries, and flagged deliveries) and all network deliveries through
`GET /deliveries`; the flagged count links to flagged runs in My Runs/review.
`GET /deliveries/mine` also returns all deliveries to admins. An admin can
also use `custom:locationId=loc-sh-royapuram` when assigned to that shelter.
Non-admin users retain their assigned-location behavior.

Shelter request creation sends the selected shelter's `locationId`.
Editing/cancelling uses `expectedVersion`; admins can manage requests across
shelters. If a token is stale after a group or location assignment changes,
sign out, clear site data, and sign in again.

The Matches page's 390px layout separates score, quantity, distance, and
reason text, stacks the pickup/delivery route, and keeps the Claim button
full-width inside its card. The desktop layout is unchanged.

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

The HTTP API JWT authorizer uses issuer
`https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_N8YNG5m3g` and
audience `4ns2p35pa96hidaisl2126dk76`. Configure CORS for the localhost
development origin and the Amplify app origin, allowing `GET`, `POST`,
`PATCH`, `OPTIONS`, and the `Authorization` and `Content-Type` headers. The
`OPTIONS /{proxy+}` preflight route is unauthenticated. The Lambda handler also
returns an empty 200 for OPTIONS before authentication.

For React Router deep links, configure an Amplify Hosting rewrite with source
`</^[^.]+$/>`, target `/index.html`, and status `200 (Rewrite)`. This is
optional if users only open the app root, but needed for direct navigation or
refreshes on client-side routes. It routes extensionless app paths to the SPA
without rewriting JavaScript, CSS, or image assets.

For the API Gateway HTTP API CORS configuration, allow
`http://localhost:5173` and `https://blanket-run-iym3os.amplify.app` (plus any
configured custom domain). Allow methods `GET`, `POST`, `PATCH`, and `OPTIONS`;
allow headers `Authorization` and `Content-Type`. Cookies are not used, so
leave `Allow-Credentials` disabled.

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
$env:DEMO_RESET_CONFIRM = "YES"
node scripts/reset-demo.mjs
node scripts/seed.mjs
node --env-file=scripts/.env scripts/audit.mjs
node scripts/race-test.mjs
node --env-file=scripts/.env scripts/audit.mjs
$env:MIDROUTE_TEST_CONFIRM = "I_OWN_THIS_API"
node scripts/midroute-test.mjs
```

`seed.mjs` loads `scripts/.env` directly and gives its values precedence over
shell variables. `reset-demo.mjs` also loads that file directly; set
`DEMO_RESET_CONFIRM=YES` in the file or in the shell environment before
running it. The audit script reads process environment variables, so the
`--env-file` option supplies the configured table names and AWS region.
Set `RACE_TEST_CONFIRM=I_OWN_THIS_API` in `scripts/.env` before running the
race test. The mid-route confirmation can be supplied in the shell as shown
or in `scripts/.env`.

`DEMO_LOCATIONS_JSON` must be a JSON array containing four real
`COLLECTION_POINT` and four `SHELTER` entries, each with an `area`, `lat`, and
`lng`. Provide neighborhood names and coordinates for your city; the scripts
do not guess them. The first collection-point entry keeps ID
`loc-cp-anna-nagar`, and the first shelter entry keeps ID
`loc-sh-royapuram`; set their areas and coordinates to match those existing
Cognito location assignments. The seed includes 12 bundles, six requests, and
the tight case: one 10-blanket bundle and two shelters each needing exactly 10.

The reset script requires `DEMO_RESET_CONFIRM=YES` and touches only
deterministic `demo-*` fixtures and the `bnd-test-1`/`req-2001` mid-route
fixture. It does not remove manual curl/UI UUID records; delete those
separately if they cause audit violations. Run the audit after reset and
before/after the race, and proceed only if it reports zero violations. The
race test requires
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
`RACE_CONCURRENCY` to override the request count. The current AWS Lambda
concurrency quota is 400, and the 20-way race passes at that concurrency.
Run the audit before and after the race; both should report `0 violations`.
`audit.mjs` scans the configured request and delivery tables and checks the
stock invariant for every non-cancelled request. The scripts use the AWS SDK
default credential chain (or `AWS_PROFILE`) and do not print passwords or
tokens.

`midroute-test.mjs` can be repeated: it resets its fixtures, then verifies
that cancelling a request after a volunteer claims it flags the delivery and
adds a `DELIVERY_REVIEW_REQUIRED` feed event. It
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
  Lambda concurrency quota of 400 and passes; `RACE_CONCURRENCY` can adjust
  the batch.
- SNS currently uses one confirmed demo email subscription. Production
  notifications need verified email addresses and any required push,
  WhatsApp, or SMS channels; SMS in India requires DLT compliance.
- The SNS topic is `br-alerts` in `ap-south-1`. Demo notifications use
  confirmed email subscriptions. Add another subscription with
  `aws sns subscribe --topic-arn arn:aws:sns:ap-south-1:202777634215:br-alerts --protocol email --notification-endpoint <confirmed-demo-email>`
  and confirm it using the AWS confirmation link. Do not rely on an
  unconfirmed subscription.
- Hosts and shelters need an admin verification process before an admin
  assigns their `custom:locationId`.
- Maps use Leaflet and OpenStreetMap. Amazon Location Service for live traffic
  and multi-stop routing is a possible next step.
- The activity feed uses the constant `GLOBAL` partition key; shard by day or
  region if the feed grows to larger scale.
- Offline or low-signal caching and an SMS fallback are future work.
- Hindi and Tamil localization, a language switcher, and localization checks
  are future work; these are not currently implemented.
- QR labels contain only a bundle ID; pickup authorization relies on the
  signed-in volunteer owning the active claim.
- Configure the Amplify SPA rewrite if deep links or route refreshes need to
  work; see [Amplify Hosting](#amplify-hosting).

## AI tools used

GitHub Copilot in VS Code was used for code assistance, debugging, and
documentation. Product design, testing, and review were done by the team.
