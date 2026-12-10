import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli-argument-boundary'

export const ZOTZ_FLOWS_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['flows', 'list'],
    summary: 'List the flows stored on this Zotz',
    usage: 'orca flows list [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    notes: ['With --environment the list comes from that paired server, where its flows run.'],
    examples: ['orca flows list']
  },
  {
    path: ['flows', 'run'],
    summary: 'Run a flow by hand',
    usage: 'orca flows run <slug> [--input name=value ...] [--wait] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'slug', 'input', 'wait'],
    positionalArgs: ['slug'],
    repeatableFlags: ['input'],
    notes: [
      'Repeat --input for each field; values are converted to the type the manual trigger declares.',
      '--wait follows the run until it ends and prints the state of every step.'
    ],
    examples: [
      'orca flows run revisar-pr --input pr=123 --wait',
      'orca flows run limpieza --environment msi'
    ]
  },
  {
    path: ['flows', 'runs'],
    summary: 'Show the recent runs of a flow with the state of each step',
    usage: 'orca flows runs <slug> [--limit <n>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'slug', 'limit'],
    positionalArgs: ['slug'],
    examples: ['orca flows runs revisar-pr --limit 3']
  },
  {
    path: ['flows', 'export'],
    summary: 'Print a flow as a zotz-flow/v1 file',
    usage: 'orca flows export <slug> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'slug'],
    positionalArgs: ['slug'],
    examples: ['orca flows export revisar-pr > revisar-pr.zotz-flow.json']
  },
  {
    path: ['flows', 'import'],
    summary: 'Save a zotz-flow/v1 file as a flow',
    usage: 'orca flows import <file> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'file'],
    positionalArgs: ['file'],
    notes: [
      'A flow with the same id is replaced; use --file - to read the file from stdin.',
      'The flow is checked before saving: errors block it, warnings are listed.',
      'Webhook triggers may leave out `token`: the flow keeps its current token or gets a new one.',
      'With --environment the flow is saved on that paired server, where it runs.'
    ],
    examples: [
      'orca flows import revisar-pr.zotz-flow.json',
      'orca flows import lunes.zotz-flow.json --environment msi'
    ]
  },
  {
    path: ['flows', 'validate'],
    summary: 'Check a zotz-flow/v1 file without saving it',
    usage: 'orca flows validate <file> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'file'],
    positionalArgs: ['file'],
    notes: ['Exits 1 when the flow has errors; warnings alone still pass.'],
    examples: ['orca flows validate lunes.zotz-flow.json']
  },
  {
    path: ['flows', 'schema'],
    summary: 'Print the JSON Schema of a zotz-flow/v1 file',
    usage: 'orca flows schema',
    allowedFlags: [...GLOBAL_FLAGS],
    examples: ['orca flows schema > zotz-flow-v1.schema.json']
  },
  {
    path: ['flows', 'enable'],
    summary: 'Turn a flow on so its schedule and event triggers fire',
    usage: 'orca flows enable <slug> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'slug'],
    positionalArgs: ['slug'],
    examples: ['orca flows enable revisar-pr']
  },
  {
    path: ['flows', 'disable'],
    summary: 'Turn a flow off; it can still run by hand',
    usage: 'orca flows disable <slug> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'slug'],
    positionalArgs: ['slug'],
    examples: ['orca flows disable revisar-pr']
  },
  {
    path: ['flows', 'backup'],
    summary: "Show or set this machine's GitHub backup of flows",
    usage: 'orca flows backup [--repo <owner/name>] [--off] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'repo', 'off'],
    notes: [
      'One shared repo, one file per flow. Git must be able to push to it (for example after `gh auth setup-git`).',
      'Without flags it prints the backup state.'
    ],
    examples: ['orca flows backup --repo HugoRodriguezDEV/zotz-flows', 'orca flows backup --off']
  },
  {
    path: ['flows', 'sync'],
    summary: 'Sync flows with the GitHub backup now',
    usage: 'orca flows sync [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    notes: [
      'Flows this machine has follow the newest copy; flows only in the repo are listed, not imported.'
    ],
    examples: ['orca flows sync', 'orca flows sync --environment msi']
  },
  {
    path: ['flows', 'restore'],
    summary: 'Bring flows from the GitHub backup that this machine lacks',
    usage: 'orca flows restore [<slug>] [--slug <slug> ...] [--all] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'slug', 'all'],
    positionalArgs: ['slug'],
    repeatableFlags: ['slug'],
    notes: ['Restored flows start turned off; turn each on with `orca flows enable <slug>`.'],
    examples: ['orca flows restore revisar-pr', 'orca flows restore --all']
  }
]
