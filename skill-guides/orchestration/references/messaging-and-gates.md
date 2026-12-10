# Messaging and gates

Handle a whole `check` batch before the next `check`.

Groups (`@all`, `@idle`, `@codex`, ...) reach the live workers of your Run;
`@worktree:<id>` also reaches coordinators in that workspace. Use groups only
for deliberate fan-out.

To reach an agent on a paired server, use `send --on <server>`; a reply to mail
from another server needs no flag. See
[Placement and remote execution](placement-and-remote.md).

## Talk to another conversation

Each conversation in the sidebar has a short name (`salmon`). To work with one
outside a Run:

- `ORCA agent list` shows this machine's conversations: short name, agent,
  state, title and chat address.
- `ORCA orchestration send --to wt:<name> --subject "<topic>" --body "<message>"`
  mails that conversation's open chat. Answer its mail with
  `ORCA orchestration reply --id <message id> --body "<answer>"`.
- Add `--on "<server>"` only when the user asked for a conversation on that
  server or a link notice shows it; the name is then looked up there.
- In a chat, replies arrive as new turns. Elsewhere,
  `ORCA orchestration check --wait` waits for one.

## Multi-project session (lead and members)

When one task spans several repos (an orchestrator repo with the app repos
cloned inside it, or a folder that holds several projects), one conversation
leads and one conversation per project works for it:

- As the lead, open a conversation in each project with
  `ORCA worktree create --repo <repo> --name <name> --agent <agent> --group "<group>"`.
  `ORCA repo list` names the repos; register a clone that is not listed with
  `ORCA repo add <path>`. Each one joins the group, you lead it, and every
  member gets a notice saying it works for you.
- Hand each member its part with `send --to wt:<name>`; keep the plan and the
  overall result yourself. Members report back with `reply` or `send`.
- As a member, work only in your own project, follow the lead's instructions
  and report to it; ask before changing scope.
- The user can also pick the lead in the sidebar (the conversation's menu,
  "Lead the group"), and the "New group" dialog can start the whole session.
