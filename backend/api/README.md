# Blanket Run API Lambda

This Lambda handles API Gateway HTTP API payload format 2.0 events. The HTTP API
JWT authorizer should validate the Cognito ID token before forwarding a request.
The handler also checks that a `sub` claim is present. Every response is JSON;
errors use `{"message":"..."}`.

## Routes implemented

| Method and path | Behavior | Access |
| --- | --- | --- |
| `GET /locations` | Lists all locations. | Any authenticated user |
| `GET /bundles?status=AVAILABLE` | Lists bundles, optionally filtered by status; reads the `byStatus` GSI. | Any authenticated user |
| `POST /bundles` | Creates an available bundle and its feed event atomically. | `hosts` or `admins`; hosts are limited to `custom:locationId` |
| `GET /requests?status=OPEN` | Lists requests, optionally filtered by status; reads the `byStatus` GSI. | Any authenticated user |
| `POST /requests` | Creates an open request with all quantity available. | `shelters` or `admins`; shelters are limited to `custom:locationId` |
| `PATCH /requests/{id}` | Version-checks request changes or cancellation while preserving open stock. | Owning `shelters` user or `admins` |
| `GET /matches` | Ranks compatible available bundles and open requests by urgency, proximity, and quantity fit. | `volunteers` or `admins` |
| `POST /deliveries` | Claims a bundle atomically, reserves request quantity, and writes a feed event. Claims expire after two hours. | `volunteers` or `admins` |
| `GET /deliveries` | Lists all deliveries for the admin dashboard. | `admins` only |
| `POST /deliveries/{id}/pickup` | Marks the delivery and bundle picked up atomically. | Owning volunteer |
| `POST /checkin` | QR check-in by bundle ID; verifies the caller's active claim and atomically marks delivery and bundle picked up. | `volunteers` or `admins` |
| `POST /deliveries/{id}/deliver` | Marks delivery and bundle delivered, updates delivered quantity, and fulfills a completed request. | Owning volunteer |
| `POST /deliveries/{id}/cancel` | Releases an active delivery, bundle, and request quantity atomically. | Owning volunteer |
| `POST /deliveries/{id}/redirect` | Moves an active reservation to a different open request atomically. | Owning volunteer |
| `GET /feed` | Lists the latest 100 global feed events. | Any authenticated user |
| `GET /deliveries/mine` | Lists deliveries for the caller's Cognito `sub` via `byVolunteer`; admins receive all deliveries. | Any authenticated user |

The list responses are JSON arrays. Create responses return the created record
with HTTP 201. `GET /bundles` supports `AVAILABLE`, `CLAIMED`, `PICKED_UP`, and
`DELIVERED`; `GET /requests` supports `OPEN`, `FULFILLED`, and `CANCELLED`.
Omitting `status` reads all supported statuses.

`GET /matches` returns at most ten compatible bundle/request pairs, sorted by
score and then distance. Its score is
`100 * (0.45 * urgencyScore + 0.35 * proximity + 0.20 * fit)`, where urgency
maps to `0.33`, `0.66`, or `1.0`, proximity is `max(0, 1 - km / 25)`, and fit
is bundle quantity divided by open request quantity. For redirect suggestions,
`forDeliveryId` uses the caller's active delivery bundle and omits its current
request. `excludeDeliveryId` omits the current request for another caller-owned
delivery.

## Lambda environment

Set the following table-name variables on the function. `AWS_REGION` is set by
the Lambda runtime; `AWS_DEFAULT_REGION` is accepted as a fallback for local
execution.

| Variable | DynamoDB table |
| --- | --- |
| `LOCATIONS_TABLE` | `br-locations` |
| `BUNDLES_TABLE` | `br-bundles` |
| `REQUESTS_TABLE` | `br-requests` |
| `DELIVERIES_TABLE` | `br-deliveries` |
| `EVENTS_TABLE` | `br-events` |

The `br-bundles` and `br-requests` tables need the `byStatus` GSI. The
`br-deliveries` table needs the `byVolunteer` GSI. The `br-events` partition
key and sort key are `feed` and `ts`.

The AWS SDK v3 packages in this function's `devDependencies` support local
tests; Lambda uses the SDK supplied by its Node.js runtime. The packaging script
excludes `node_modules`.

## Lambda execution-role permissions

The following is the DynamoDB data-plane policy for these routes. Replace
`<partition>`, `<region>`, `<account-id>`, and each `<table-name>` with the
values in the deployment. The index resources are included because a query
against a GSI is authorized against its index ARN. The transaction writes are
authorized through `PutItem` and `ConditionCheckItem`; there is no separate
`dynamodb:TransactWriteItems` IAM action.
QR check-in reuses the existing `Query` permission for the `byVolunteer` GSI,
`UpdateItem` permissions for deliveries and bundles, and `PutItem` permission
for feed events; it requires no new IAM actions.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "ReadLocations",
      "Effect": "Allow",
      "Action": [
        "dynamodb:GetItem",
        "dynamodb:Scan"
      ],
      "Resource": [
        "arn:<partition>:dynamodb:<region>:<account-id>:table/<locations-table>",
        "arn:<partition>:dynamodb:<region>:<account-id>:table/<bundles-table>",
        "arn:<partition>:dynamodb:<region>:<account-id>:table/<requests-table>",
        "arn:<partition>:dynamodb:<region>:<account-id>:table/<deliveries-table>"
      ]
    },
    {
      "Sid": "QueryBundleRequestAndVolunteerIndexes",
      "Effect": "Allow",
      "Action": "dynamodb:Query",
      "Resource": [
        "arn:<partition>:dynamodb:<region>:<account-id>:table/<bundles-table>/index/*",
        "arn:<partition>:dynamodb:<region>:<account-id>:table/<requests-table>/index/*",
        "arn:<partition>:dynamodb:<region>:<account-id>:table/<deliveries-table>/index/*"
      ]
    },
    {
      "Sid": "ReadGlobalFeed",
      "Effect": "Allow",
      "Action": "dynamodb:Query",
      "Resource": "arn:<partition>:dynamodb:<region>:<account-id>:table/<events-table>"
    },
    {
      "Sid": "CreateLedgerAndFeedRecords",
      "Effect": "Allow",
      "Action": "dynamodb:PutItem",
      "Resource": [
        "arn:<partition>:dynamodb:<region>:<account-id>:table/<bundles-table>",
        "arn:<partition>:dynamodb:<region>:<account-id>:table/<requests-table>",
        "arn:<partition>:dynamodb:<region>:<account-id>:table/<deliveries-table>",
        "arn:<partition>:dynamodb:<region>:<account-id>:table/<events-table>"
      ]
    },
    {
      "Sid": "UpdateInventoryRequestsAndDeliveries",
      "Effect": "Allow",
      "Action": "dynamodb:UpdateItem",
      "Resource": [
        "arn:<partition>:dynamodb:<region>:<account-id>:table/<bundles-table>",
        "arn:<partition>:dynamodb:<region>:<account-id>:table/<requests-table>",
        "arn:<partition>:dynamodb:<region>:<account-id>:table/<deliveries-table>"
      ]
    },
    {
      "Sid": "VerifyLocationTypeInCreateTransactions",
      "Effect": "Allow",
      "Action": "dynamodb:ConditionCheckItem",
      "Resource": "arn:<partition>:dynamodb:<region>:<account-id>:table/<locations-table>"
    }
  ]
}
```

Attach the Lambda basic execution policy (CloudWatch Logs write access) as well.
The API Gateway authorizer and integrations are configured outside this
function.

## curl examples

Set `API_URL` to the deployed HTTP API base URL (without a trailing slash) and
`ID_TOKEN` to a valid Cognito ID token:

```bash
export API_URL="https://example.execute-api.ap-south-1.amazonaws.com"
export ID_TOKEN="<cognito-id-token>"
```

List locations:

```bash
curl --fail-with-body -H "Authorization: Bearer $ID_TOKEN" \
  "$API_URL/locations"
```

List all bundles, or filter by status:

```bash
curl --fail-with-body -H "Authorization: Bearer $ID_TOKEN" \
  "$API_URL/bundles?status=AVAILABLE"
```

Create a bundle as a host assigned to `point-central`:

```bash
curl --fail-with-body -X POST "$API_URL/bundles" \
  -H "Authorization: Bearer $ID_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"collectionPointId":"point-central","itemType":"BLANKET","quantity":10,"note":"Clean, folded blankets"}'
```

List open requests, or omit `status` for all request statuses:

```bash
curl --fail-with-body -H "Authorization: Bearer $ID_TOKEN" \
  "$API_URL/requests?status=OPEN"
```

Get ranked bundle/request matches:

```bash
curl --fail-with-body -H "Authorization: Bearer $ID_TOKEN" \
  "$API_URL/matches"
```

Get alternative requests for an active delivery:

```bash
curl --fail-with-body -H "Authorization: Bearer $ID_TOKEN" \
  "$API_URL/matches?forDeliveryId=delivery-123&excludeDeliveryId=delivery-123"
```

Create a request as a shelter assigned to `shelter-north`:

```bash
curl --fail-with-body -X POST "$API_URL/requests" \
  -H "Authorization: Bearer $ID_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"shelterId":"shelter-north","itemType":"BLANKET","qtyNeeded":10,"urgency":3,"note":"Needed tonight"}'
```

Update a shelter request with its current version:

```bash
curl --fail-with-body -X PATCH "$API_URL/requests/request-456" \
  -H "Authorization: Bearer $ID_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"expectedVersion":1,"qtyNeeded":12,"urgency":3,"note":"Needed tonight"}'
```

Cancel a shelter request:

```bash
curl --fail-with-body -X PATCH "$API_URL/requests/request-456" \
  -H "Authorization: Bearer $ID_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"expectedVersion":1,"status":"CANCELLED"}'
```

Claim a compatible available bundle as a volunteer:

```bash
curl --fail-with-body -X POST "$API_URL/deliveries" \
  -H "Authorization: Bearer $ID_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"bundleId":"bundle-123","requestId":"request-456"}'
```

Mark a delivery picked up:

```bash
curl --fail-with-body -X POST "$API_URL/deliveries/delivery-123/pickup" \
  -H "Authorization: Bearer $ID_TOKEN"
```

Check in a claimed bundle by QR:

```bash
curl --fail-with-body -X POST "$API_URL/checkin" \
  -H "Authorization: Bearer $ID_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"bundleId":"bundle-123"}'
```

Mark a delivery complete:

```bash
curl --fail-with-body -X POST "$API_URL/deliveries/delivery-123/deliver" \
  -H "Authorization: Bearer $ID_TOKEN"
```

Release or return an active delivery:

```bash
curl --fail-with-body -X POST "$API_URL/deliveries/delivery-123/cancel" \
  -H "Authorization: Bearer $ID_TOKEN"
```

Redirect an active delivery to another request:

```bash
curl --fail-with-body -X POST "$API_URL/deliveries/delivery-123/redirect" \
  -H "Authorization: Bearer $ID_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"newRequestId":"request-789"}'
```

List the latest activity:

```bash
curl --fail-with-body -H "Authorization: Bearer $ID_TOKEN" \
  "$API_URL/feed"
```

List deliveries belonging to the signed-in volunteer:

```bash
curl --fail-with-body -H "Authorization: Bearer $ID_TOKEN" \
  "$API_URL/deliveries/mine"
```
