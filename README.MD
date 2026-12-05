# Forge: evidence-driven procurement intelligence for construction

[![CI](https://github.com/Chirag240105/forge/actions/workflows/ci.yml/badge.svg)](https://github.com/Chirag240105/forge/actions/workflows/ci.yml)
[![Secret scan](https://github.com/Chirag240105/forge/actions/workflows/secret-scan.yml/badge.svg)](https://github.com/Chirag240105/forge/actions/workflows/secret-scan.yml)

Kaya AI Grand Challenge, Track 03 (Vertical Agents).

A procurement team gets a specification and several supplier bids. Forge compares them, quotes the source of what it finds, says how confident it is, and sends anything unsure or consequential to a person. Every run ends waiting for a human decision.

![Bid leveling: three switchgear bids side by side](docs/images/bid-leveling.png)

![A finding with the quoted specification line and bid line](docs/images/finding-with-sources.png)

## What you get from a run

- **Bid leveling:** base price, exclusions, lead time and terms side by side.
- **Specification compliance:** each requirement against each vendor, as compliant, non compliant or unknown.
- **Delivery risk** against the required on site date, and **vendor certificate** gaps.
- **Sources, confidence and a human review flag** on every finding, plus run warnings and open questions.
- **Structured output:** JSON from the API, the web UI's "Download JSON" button and the MCP server. A versioned PDF report that states the approval status.

One finding from a real run on the sample data, with IDs shortened:

```json
{
  "category": "TECHNICAL_COMPLIANCE",
  "claim": "Vendor 6b14…77d4: Short-circuit withstand offered 50 kA vs required >= 65 kA.",
  "assessment": "NON_COMPLIANT",
  "severity": "HIGH",
  "confidence": 0.9,
  "verificationStatus": "VERIFIED",
  "requiresHumanReview": true,
  "evidenceRefs": [
    { "documentId": "6b14…77d5", "page": 1, "excerpt": "Short-circuit withstand: 65 kA minimum", "sourceType": "DIRECT" },
    { "documentId": "6b14…77e5", "page": 1, "excerpt": "Short-circuit withstand: 50 kA", "sourceType": "DIRECT" }
  ]
}
```

The web UI and PDF report show names in place of these IDs. The MCP server adds `vendorName` and `documentName` beside them.

## How it avoids making things up

1. The model only **reads and quotes**. It does not decide compliance.
2. Code checks that every quote is in the document and that the value is inside the quote. Anything else is discarded and listed as an open question.
3. **Comparisons are done in code**, with unit conversion (1.7 MW is checked against 1,750 kW).
4. A pass is withheld when the specification line asks for more than the offer states, for example "480 V, 3 phase, 60 Hz" answered with "480 V".
5. A separate verifier rechecks quotes. A finding is `VERIFIED` only with a quote from a document.
6. Document text is treated as untrusted. Likely prompt injection raises a run warning.
7. **AI proposes, the API validates, humans approve.** The MCP approval tool refuses without `confirmedByHuman: true`.

## Unseen equipment

The sample project is switchgear. To check that nothing depends on it, this runs the same compliance step on centrifugal chillers, which the code has no rules for:

```bash
cd apps/ai && PYTHONPATH=. .venv/bin/python ../../samples/chiller-check/run.py
```

It needs `LLM_PROVIDER=gemini`. In our runs the sound bid passed all six requirements. The weak bid failed on capacity (1.7 MW against 1,750 kW) and on performance, its missing and mismatched items went to a person, and the instruction planted in it was reported as possible prompt injection.

## Security

- Every record is scoped to an organisation, and each request rechecks the user's active membership.
- Role checks guard sensitive actions such as approvals. Passwords are hashed with argon2, sessions are signed tokens.
- Uploads are checked against their file signature and their SHA-256 is recorded. Files are private and reached through links that expire after 5 minutes by default.
- The AI service accepts only calls carrying the internal service token.
- The API only ever appends to the audit log.

## Models, cost and time

| | |
|---|---|
| Model | Google Gemini. We request `gemini-2.5-flash`; the API reports it served `gemini-3.5-flash-lite`. Every run records the reported name. |
| Used by | Specification compliance only. The other agents are plain code and use no tokens. |
| Tokens per sample run | about 3,000 input and 900 to 1,200 output |
| Cost per sample run | about USD 0.003 to 0.004 at list price (USD 0.30 input and 2.50 output per million tokens) |
| Model time | 2.5 to 8 seconds in our runs |

The cost shown inside the app is computed with lower fixed rates and understates the list price about threefold. Google's bill is authoritative.

With `LLM_PROVIDER=gemini`, specification and bid text is sent to Google's API. With `LLM_PROVIDER=mock` nothing leaves your machine, but only three built-in electrical rules run.

## Architecture

```mermaid
flowchart LR
  UI[Web UI] --> API[Business API]
  Agent[Another agent] -- MCP --> MCP[MCP server] --> API
  API --> DB[(MongoDB)]
  API --> S3[(Private S3)]
  API --> AI[AI service: LangGraph agents]
  AI --> Gemini[Gemini]
```

| Path | What | Port |
|---|---|---|
| `apps/api` | Express 5 + TypeScript business API: auth, roles, documents, bids, approvals, reports, audit log | 4000 |
| `apps/ai` | FastAPI + LangGraph: planning, specialist agents, evidence verification | 8000 |
| `apps/web` | React + Vite web UI | 3000 |
| `apps/mcp` | MCP server over the business API | stdio |
| `packages/contracts` | JSON Schemas shared by the services | |

More detail: [architecture](docs/ARCHITECTURE.md), [agents](docs/AGENT_SPECIFICATIONS.md), [API](docs/API.md), [database](docs/DATABASE.md), [security](docs/SECURITY.md), [decisions](docs/adr/).

## Run it

You need Node 22 or newer, Python 3.11 or newer, Docker, a private AWS S3 bucket ([setup below](#aws-s3-setup)) and, for the model step, a Gemini API key. The commands are for Linux and macOS.

**1. Configure.** Do this first, because setup links `.env` into the services.

```bash
cp .env.example .env
```

In `.env` set:

| Key | Value |
|---|---|
| `AWS_REGION`, `AWS_S3_BUCKET` | your bucket |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | add these, or use an AWS profile |
| `LLM_PROVIDER` | `gemini` (the example file says `mock`) |
| `LLM_API_KEY` | your Gemini key |

**2. Install and start the database.**

```bash
scripts/install/setup-dev.sh --no-plugins
docker compose up -d
```

**3. Start the three services**, each in its own terminal, from the repository root.

```bash
(cd apps/ai && .venv/bin/uvicorn app.main:app --port 8000)
```
```bash
scripts/dev/with-env.sh npm --prefix apps/api run dev
```
```bash
npm --prefix apps/web run dev
```

**4. Load the sample project.**

```bash
node scripts/dev/seed-demo.mjs
```

It creates an organisation, a project, three bids and one run, then prints a sign in for http://localhost:3000.

## Use it from another agent (MCP)

Export the sign in printed above, then start your MCP client in the repository root. Claude Code reads the committed [.mcp.json](.mcp.json).

```bash
export FORGE_EMAIL=... FORGE_PASSWORD=...
```

| Tool | Changes data | What it does |
|---|---|---|
| `list_projects`, `list_packages`, `list_bids` | no | Find the work |
| `upload_document` | yes | Upload and extract a local file |
| `run_objective` | yes | Run the specialists; returns findings, sources, confidence and an `approvalId` |
| `get_execution_status` | no | Agent runs, models, tokens, cost, time |
| `get_findings` | no | Findings with sources, run warnings and open questions |
| `list_pending_approvals` | no | What waits for a human |
| `decide_approval` | yes, irreversible | Requires `confirmedByHuman: true` |
| `generate_report` | yes | Versioned PDF report |

Configuration for other clients: [apps/mcp/README.md](apps/mcp/README.md).

## Sample data

Everything in [samples/](samples/) is **synthetic**: no real companies, clients or quotes. The three bids carry planted problems (excluded scope, a late delivery date, a 50 kA rating against 65 kA, missing payment terms, unstated phase and frequency) so there is something to find. See [samples/README.md](samples/README.md).

## Tests and CI

```bash
npm --prefix apps/api run typecheck && npm --prefix apps/api test
(cd apps/ai && LLM_PROVIDER=mock .venv/bin/python -m pytest)
npm --prefix apps/web run build && npm --prefix apps/web run test:e2e
npm --prefix apps/mcp run build
```

GitHub Actions runs these on every pull request, validates the shared schemas and scans the history for secrets. CI has no AWS or model keys. The AI tests include a model that returns invented quotes and values, to check they are rejected.

`npm --prefix apps/web run record` drives the whole journey in a real browser against your running stack.

## Known limits

- Running the app needs a real S3 bucket. Only the tests use in memory storage.
- Bid price, line items, lead time, exclusions and terms are **typed into the bid form**, not read from the bid PDF. Findings about them cite that entry and have no page number.
- Results can differ slightly between runs. For example, the model may check voltage, phase and frequency as one requirement or as three.
- At most 20 requirements are read from a specification, and long documents are cut at 24,000 characters (reported as an open question).
- Scanned, image only PDFs are flagged `OCR_REQUIRED`; no OCR provider is enabled.
- Evaluation weights and vendor certification fields are stored but not scored.
- The one line recommendation in the run summary is fixed text, not analysis. The decision belongs to the approver.
- Results appear when a run finishes; there is no live progress.
- Product discovery does not query manufacturer catalogs.
- The job queue lives in MongoDB, which suits this scale only.

## AWS S3 setup

Forge does not create AWS resources.

- Create a private bucket with Block Public Access on and default encryption on.
- Give the API identity only `s3:PutObject`, `s3:GetObject` and `s3:DeleteObject` on `arn:aws:s3:::<bucket>/*`. In production use a role, not long lived keys.
- Set bucket CORS so the browser can upload:

```json
[{ "AllowedOrigins": ["http://localhost:3000"], "AllowedMethods": ["PUT", "GET"], "AllowedHeaders": ["*"], "ExposeHeaders": ["ETag"] }]
```

- Optional: a lifecycle rule that aborts incomplete multipart uploads, and a budget alert on the account.

Files stay in S3 and are reached through short lived links. MongoDB holds metadata and checksums.

## Troubleshooting

- **MongoDB replica set error:** wait until `docker compose ps` shows MongoDB healthy.
- **401 from the AI service:** `INTERNAL_SERVICE_SECRET` must match for the API and AI service. Both read the root `.env`.
- **Uploads fail in the browser:** check the bucket CORS rule and that the web UI runs on port 3000.
- **"Request failed (429)":** the API allows 200 requests a minute by default (`RATE_LIMIT_MAX`).
- **Warning that model reading was not used:** check `LLM_PROVIDER`, `LLM_API_KEY` and your Gemini quota.
