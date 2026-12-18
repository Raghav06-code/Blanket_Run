# Blanket Run — 2:50 Demo Shot Checklist

## Before recording (off camera)

- Configure `scripts/.env` from the example. Never show it, passwords, tokens,
  or account details.
- Set `DEMO_RESET_CONFIRM=YES`; run `node scripts/reset-demo.mjs`, then
  `node --env-file=scripts/.env scripts/audit.mjs`. Record only if both pass.
- Pre-open the app, architecture diagram, `ap-south-1` console, and demo inbox.
  Keep the app walkthrough off the race-test fixture.
- Both test scripts change live data; use only your configured demo API.

| Time | Screen actions | Spoken lines |
| --- | --- | --- |
| **0:00–0:20** Hook | Show winter donation coordination; overlay “Double claim?” then “Need changed en route?” | “Winter donations are generous, but coordination is often manual.”<br>“Bundles get double-claimed, and shelter needs can change while volunteers are en route.” |
| **0:20–0:45** What it is | Open [the live app](https://blanket-run-iym3os.amplify.app); point out volunteer, host, and shelter roles. Keep URL visible. | “Blanket Run connects collection-point hosts, shelters, and volunteers in one ledger.”<br>“Hosts list bundles, shelters post exact needs, and volunteers deliver them.” |
| **0:45–1:15** AWS tour | Show [architecture](./architecture.png), then console tabs in `ap-south-1`: Amplify, Cognito, API Gateway JWT authorizer, `br-api`, five DynamoDB tables + Streams, EventBridge `rate(5 minutes)`, SNS. | “Amplify hosts the app; Cognito and the API Gateway JWT authorizer secure access.”<br>“Lambda, DynamoDB, Streams, EventBridge, and SNS power claims, review, expiry, and alerts.” |
| **1:15–1:45** App walkthrough | Sign in as `asha@example.com` (hide password); open **Pickups**, **Needs**, claim a non-test bundle, then show its status in **My Runs**. | “As Asha, I can compare available pickups with shelters’ exact needs.”<br>“I’ll claim a match and track the delivery in My Runs.” |
| **1:45–2:10** Hard problem 1 | Run `node scripts/race-test.mjs`; show **1 × 201, 19 × 409**. Then run `node --env-file=scripts/.env scripts/audit.mjs`; show **0 violations**. | “Twenty simultaneous claims target the same bundle.”<br>“One wins; nineteen conflict. The stock audit confirms zero violations.” |
| **2:10–2:35** Hard problem 2 | Run `node scripts/midroute-test.mjs` or show its resulting delivery: **Needs review**, reason, **Redirect**, Activity `DELIVERY_REVIEW_REQUIRED`, and SNS email subject. | “The shelter cancels after a volunteer has claimed the bundle.”<br>“The stream flags it, explains why, sends an alert, and supports redirect.” |
| **2:35–2:50** Close | Show the audit result and [GitHub repository](https://github.com/Raghav06-code/Blanket_Run). Caption: “20-way race test; Lambda concurrency quota: 400.” | “The race test and stock audit verify our core safeguards.”<br>“The proof uses twenty simultaneous claims, well within our current Lambda quota; see the README for details.” |

### Recording notes

- Show real command output. `audit.mjs` needs environment variables loaded; use
  `node --env-file=scripts/.env scripts/audit.mjs` otherwise.
- Use a dedicated demo inbox for SNS; keep unrelated messages private.
