# Forge MCP server

Lets another agent (Amber, Claude or any MCP client) call Forge over stdio. It is a thin client of the business API, so every permission check and human approval rule still applies.

## Run
1. Start Forge (see the root README).
2. `npm install && npm run build` in this folder.
3. Provide `FORGE_API_URL` (default `http://localhost:4000`), `FORGE_EMAIL` and `FORGE_PASSWORD` as environment variables.

```json
{
  "mcpServers": {
    "forge": {
      "command": "node",
      "args": ["apps/mcp/dist/index.js"],
      "env": { "FORGE_EMAIL": "${FORGE_EMAIL}", "FORGE_PASSWORD": "${FORGE_PASSWORD}" }
    }
  }
}
```

## Tools
| Tool | Changes data | What it does |
|---|---|---|
| `list_projects`, `list_packages`, `list_bids` | no | Find the work |
| `upload_document` | yes | Upload and extract a local file |
| `run_objective` | yes | Run the specialists; returns findings, sources, confidence and an `approvalId` |
| `get_execution_status`, `get_findings` | no | Agent runs, models, cost, time; findings with sources |
| `list_pending_approvals` | no | What waits for a human |
| `decide_approval` | yes, irreversible | Requires `confirmedByHuman: true` |
| `generate_report` | yes | Versioned PDF report |
