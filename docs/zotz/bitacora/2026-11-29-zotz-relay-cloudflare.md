# Relay de webhooks en Cloudflare Workers (`zotz-relay-cloudflare`)

2026-11-29

- **Problema:** el relay estaba listo para Vercel + Upstash Redis (dos cuentas) y nunca se desplegó.
- `zotz-relay` (repo aparte) ahora corre como **Cloudflare Worker** con un **Durable Object** de SQLite que reemplaza a Upstash: `worker/index.ts`, `src/sql-relay-store.ts`, `wrangler.jsonc`. El handler y la API no cambian, así que Zotz no cambia: solo la URL (`https://zotz-relay.<subdominio>.workers.dev`).
- El long-poll espera en el Worker y le pregunta al Durable Object por el último aviso cada 3 s; el Durable Object solo trabaja en esas llamadas cortas.
- Se quitaron `api/`, `vercel.json`, el almacén de Upstash, el de memoria y el servidor local de Node: `npm run dev` es `wrangler dev`.
- Guía actualizada: [`guias/RELAY.md`](../guias/RELAY.md) (despliegue, costos del plan gratis, desarrollo local) y el §8 de [`TASKS-SPEC.md`](../specs/TASKS-SPEC.md).
- Verificado: `npm test` (10 pruebas; las nuevas cubren numeración tras reiniciar, retención de 7 días, entregas repetidas, documentos y un webhook firmado que llega a `/v1/events`), `tsc` para Node y para Workers, y `wrangler dev` con el runtime de Cloudflare: el long-poll recibió el webhook al segundo, firma mala → 401, entrega repetida → `duplicate`, sin token → 401.
- **Desplegado** el 2026-11-29 en `https://zotz-relay.rodriguezrosales-development.workers.dev` (cuenta de Cloudflare de Hugo). En producción: `GET /` responde, el token de la Mac entra, sin token da 401 y un webhook firmado con el secreto se acepta. Secretos y tokens solo en `~/.zotz-relay/` (modo 600) y en los secretos del Worker.
- **Sin probar:** una GitHub App real mandando webhooks y el tablero de Zotz conectado al relay.
