# Blanket Run — Project Submission

**Problem.** Winter blankets and jackets move through collection points, shelters, and volunteers via chat. Double claims and mid-route need changes disrupt delivery.

**What we built.** Blanket Run is a React/Vite ledger: hosts list bundles, shelters post needs, and volunteers claim, pick up, deliver, or redirect.

**Where AWS fits.** Amplify hosts React/Vite; Cognito handles group/JWT auth; API Gateway authorizes requests. Lambda runs the API and stream/expiry workers. DynamoDB stores five tables, protects claims with transactions, and Streams flag changed deliveries. EventBridge expires claims every five minutes; SNS emails review alerts. CloudWatch/IAM support operations.

**Proof.** Twenty simultaneous claims yield exactly one HTTP 201 and nineteen 409s; the stock audit reports zero violations before and after. A mid-route change sets `needsReview`, triggers an SNS email, and lets the volunteer redirect.

**AI tools used.** GitHub Copilot in VS Code assisted with coding, debugging, and documentation; the team handled architecture, design, testing, and review.
