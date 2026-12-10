/** Commands that act only on this machine: dispatch ignores --environment / --pairing-code for them, and help does not offer them. */
export function ignoresRemoteSelection(commandPath: readonly string[]): boolean {
  return (
    commandPath[0] === 'account' ||
    commandPath[0] === 'artifacts' ||
    commandPath[0] === 'environment' ||
    // Paired servers come from the local store; routing SSH lookup would mix two machines in one list.
    commandPath.join(' ') === 'host list' ||
    // Removes ids that `host list` printed from this runtime; an ambient selection must not retarget it.
    commandPath.join(' ') === 'host rm' ||
    commandPath[0] === 'serve' ||
    // Zotz: `agent list` lists a paired server's conversations too.
    (commandPath[0] === 'agent' && !['launch', 'list'].includes(commandPath[1] ?? '')) ||
    commandPath[0] === 'vm' ||
    commandPath[0] === 'agent-context' ||
    // Validating or printing the zotz-tasks schema reads only local files.
    (commandPath[0] === 'tasks' && ['validate', 'schema'].includes(commandPath[1] ?? '')) ||
    (commandPath[0] === 'flows' && ['validate', 'schema'].includes(commandPath[1] ?? '')) ||
    commandPath[0] === 'profile' ||
    // Authoring works on local files; the handler refuses explicit remote flags.
    (commandPath[0] === 'plugin' &&
      ['create', 'validate', 'inspect'].includes(commandPath[1] ?? ''))
  )
}
