# Blanket Run — Project Submission

**Problem.** Winter volunteer groups coordinate blankets and jackets via chat; double claims and mid-route shelter changes disrupt deliveries.

**What we built.** Blanket Run is a React/Vite ledger: hosts list bundles, shelters post needs, and volunteers claim, pick up, deliver, or redirect. QR labels support pickup check-in.

**Where AWS fits.** Amplify hosts the app; Cognito handles group/JWT auth; API Gateway secures its HTTP API. Lambda runs the API and stream/expiry workers. DynamoDB stores five tables, protects claims with conditional transactions, and Streams flag affected deliveries. EventBridge expires claims every five minutes; SNS emails review alerts. CloudWatch and IAM support operations.

**Proof.** Twenty simultaneous claims produced one HTTP 201 and nineteen 409s; audits showed zero stock violations before and after. A mid-route change sets `needsReview`, triggers SNS email, and lets volunteers redirect.

**AI tools used.** GitHub Copilot in VS Code assisted with coding, debugging, and documentation. The team handled architecture, design, testing, and review.
