# Base de Orca más allá de los últimos 30 releases (`zotz-release-base-probe`)

2026-12-10 · Spec: [`UPDATES-SPEC.md`](../specs/UPDATES-SPEC.md) §3

- **Problema:** el release de main falló en `version` con "No Orca release is merged into this commit". Desde la última sincronización (base 1.4.259), Orca publicó más de 30 releases. `zotz-release-version.mjs` solo revisaba los 30 tags más nuevos, así que la base quedó fuera.
- **Qué cambió:** la base se busca por tandas de 30 tags, de la más nueva a la más vieja, hasta encontrar una cuyo corte ya esté en el commit. El error se conserva si ninguna lo está.
- **Verificado:** el script corrió en local sobre main y calculó la versión.
