# Sesión multiproyecto: padre e hijas (`zotz-sesion-multiproyecto`)

2026-12-10 · Spec: [`SPEC-grupos.md`](../specs/SPEC-grupos.md) §3.7 · Va encima de `zotz-grupos-servidor`

- **Problema:** una tarea que cruza varios repos (qonda, tedyc) se resolvía con un solo chat sobre la carpeta padre. Los grupos juntaban conversaciones, pero ninguna mandaba y las hijas no sabían que debían obedecer.
- **Qué cambió:**
  - `ZotzLinkGroup.leader`, que viaja con la sincronización de grupos.
  - `setPeers` con `lead`/`group` y avisos según el rol: el padre reparte, las hijas siguen y reportan (`zotz-link-notice.ts`); el host guarda el rol en `zotz-link-peers.json`.
  - El agente sin grupo que crea una conversación con `--group` queda como padre de ese grupo (`zotz-group-placement.ts`).
  - "Marcar como padre del grupo" en el menú y una corona en la fila.
  - El diálogo "Nuevo grupo" permite elegir la conversación padre: el padre recibe la tarea y las hijas esperan sus instrucciones.
  - Sección "Multi-project session" en la guía de orquestación (`bundled-skill-guides.ts` regenerado).
- **Verificado:** pruebas de `links/` y `conversation-links/` (26), incluida una nueva: el agente sin grupo que arranca una conversación con `--group` queda como padre. oxlint y oxfmt en los archivos tocados.
- **Sin probar:** el typecheck completo en local (lo hace el CI, por el límite de memoria de la Katana), el diálogo en la app y una sesión real con qonda/tedyc.
