# Flows

A flow is a Zotz automation built from steps (agent, command, condition, approval, notify, HTTP, template, loop, subflow) and fired by triggers (manual, chat command, schedule, agent finished, pull request, task moved, webhook). Flows live on the machine that runs them. Create one from a chat when the user asks for something that should run later, on a schedule, or on an event.

```text
ORCA flows list --json
ORCA flows schema > /tmp/zotz-flow-v1.schema.json
ORCA flows export <slug>                    # an existing flow as a starting point
ORCA flows validate <file> [--json]         # checks only; saves nothing
ORCA flows import <file> [--environment <server>] --json
ORCA flows enable <slug>
ORCA flows disable <slug>
ORCA flows run <slug> [--input name=value ...] --wait
```

## Creating a flow from a chat

1. Ask what should happen, when, and on which machine. A flow runs on the machine it is saved on: `--environment <server>` saves it on that paired server (it keeps running when the laptop is off).
2. Write a `zotz-flow/v1` file. Start from `ORCA flows export <slug>` of a similar flow when one exists; otherwise follow `ORCA flows schema`. Rules:
   - `id` and `slug` are lowercase words with dashes; the slug must be new on that machine.
   - Node `name`s are identifiers (`listar`, `revisar_pr`) used in templates: `{{listar.output}}`, `{{revisar.json.riesgo}}`, `{{trigger.text}}`.
   - Connect steps with `edges` (`from.port` is `main`, or a condition/switch/loop port). Every trigger starts the first step.
   - Leave `token` out of webhook triggers; Zotz generates it.
   - Command steps never interpolate templates into the command: pass values through `env` and read `$ZOTZ_FLOW_<NAME>`.
   - Set `"enabled": false`.
3. Run `ORCA flows validate <file>` and fix every error.
4. Show the user the flow in plain words (trigger, steps, machine) and the file. Do not save it before they agree.
5. `ORCA flows import <file>`. It stays off: the user can review it on the Flows canvas. Turn it on with `ORCA flows enable <slug>` only when the user says so.

Example: every Monday at 9:00 (Mexico City), list open PRs and notify.

```json
{
  "schema": "zotz-flow/v1",
  "flow": {
    "id": "prs-abiertos-lunes",
    "name": "PRs abiertos cada lunes",
    "slug": "prs-abiertos-lunes",
    "description": "Lists open PRs every Monday at 9 and notifies.",
    "hostId": "local",
    "enabled": false,
    "triggers": [
      {
        "id": "cada-lunes",
        "kind": "schedule",
        "rrule": "FREQ=WEEKLY;BYDAY=MO;BYHOUR=9;BYMINUTE=0",
        "timezone": "America/Mexico_City",
        "dtstart": 1765296000000
      },
      { "id": "a-mano", "kind": "manual", "inputs": [] }
    ],
    "nodes": [
      {
        "id": "listar",
        "name": "listar",
        "kind": "command",
        "command": "gh pr list --state open --limit 50",
        "cwd": "/abs/path/to/repo",
        "position": { "x": 0, "y": 0 }
      },
      {
        "id": "avisar",
        "name": "avisar",
        "kind": "notify",
        "title": "PRs abiertos",
        "body": "{{listar.output}}",
        "position": { "x": 0, "y": 160 }
      }
    ],
    "edges": [
      { "id": "e1", "from": { "nodeId": "listar", "port": "main" }, "to": { "nodeId": "avisar" } }
    ]
  }
}
```

Agent steps need a workspace (`workspaceSource`, `runContext`, `setupDecision`): copy them from `ORCA flows export` of a flow made on the canvas rather than guessing.

## GitHub backup

`ORCA flows backup` shows whether this machine backs up its flows to a GitHub repo. With it on, every save is pushed, and a newer copy pushed from another machine replaces this one's. `ORCA flows sync` syncs now; `ORCA flows restore <slug> | --all` brings flows that are only in the repo, turned off. Never turn a backup on or restore flows unless the user asks.
