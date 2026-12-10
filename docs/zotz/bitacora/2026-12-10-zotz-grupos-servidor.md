# Grupos visibles en todas las computadoras (`zotz-grupos-servidor`)

2026-12-10 · Spec: [`SPEC-grupos.md`](../specs/SPEC-grupos.md) §3.6

- **Problema:** un grupo con conversaciones de la Katana solo se veía en la computadora donde se creó. Vivía en `GlobalSettings.zotzConversationLinks` de esa máquina, con miembros `local`/`runtime:<id>` relativos a ella.
- **Servidor:** store `zotz-groups.json` (`src/main/zotz/groups/zotz-group-store.ts`) y RPC `zotz.groups.list` / `zotz.groups.save` (capability `zotz.groups.v1`). Los miembros se guardan con la ruta del propio host (`self`) o como `external` (conversación de un cliente: `zotzDeviceId`, máquina, nombre corto, título). Cambios por grupo con "gana el `updatedAt` más nuevo" y borrados con lápida de 30 días (`applyZotzHostGroupChanges`).
- **Cliente:** `use-zotz-group-sync.ts` sincroniza cada 10 s y tras cada cambio con cada servidor que tenga la capability y con su propia máquina. Lógica pura en `zotz-group-sync.ts` (marcar cambios, proyectar al host, adoptar versiones nuevas). Todo guardado de grupos pasa por `saveZotzGroups` en `zotz-link-actions.ts`, que marca `updatedAt` y recuerda borrados (`zotzDeletedGroups`).
- **Barra:** las conversaciones de otra computadora salen en el grupo atenuadas con su máquina, sin abrirse. Los agentes del servidor también las conocen como compañeras (`reply-only`).
- **Verificado:** pruebas de la sincronización (otra computadora ve el grupo con sus externos, renombre más nuevo sin perder las conversaciones propias, versión vieja y borrado en el servidor, borrado ajeno conserva lo local, marcado de cambios); `tsrs` de web y node; oxlint/oxfmt.
- **Sin probar:** dos computadoras reales pareadas con la Katana (queda para Hugo: crear un grupo en una y abrir la otra). Teléfono: fuera de alcance mientras se use la app oficial de Orca.
- **Sorpresa:** en esta máquina `pnpm tc:node` (script paralelo) se queda esperando sin CPU; `tsrs` directo con el mismo tsconfig termina en 8 s.
