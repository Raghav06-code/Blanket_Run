# Blanket Run — Project Submission

**Problem.** During winter, blankets and jackets remain scattered at collection points while shelters run short. Volunteers coordinate through chat, so bundles can be claimed twice and shelter needs can change while a delivery is en route.

**What we built.** Blanket Run is a live ledger with role-based views for collection-point inventory, shelter requests, and claimed pickups. Volunteers see ranked matches and can claim, pick up, deliver, or redirect a run.

**Where AWS fits.** Amplify Hosting serves the React app; Cognito handles sign-in and roles; API Gateway validates tokens and invokes Lambda. DynamoDB stores ledger state, and a three-item transaction prevents double claims. DynamoDB Streams trigger Lambda and SNS notifications when a shelter changes a request. EventBridge releases expired claims.

**Proof.** A 20-way concurrent claim test returns exactly one success, while the stock audit reports zero violations.

**AI tools used.** GitHub Copilot in VS Code assisted with coding and documentation. The team handled product design, testing, and verification.
