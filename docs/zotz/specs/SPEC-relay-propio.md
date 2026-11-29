# Spec — Relay propio para la app móvil

**Reglas del fork:** [`PLAN.md`](../PLAN.md). Propuesta del 2026-11-29, aprobada por Hugo para empezar por la fase 0.

## 1. Qué queremos

Que la app de Orca en el teléfono (iPhone o Android) vea la MacBook de Hugo y le mande tareas **desde cualquier red**, sin instalar Tailscale en el teléfono y **sin pasar por los servidores de Orca** (`login.onorca.dev`, `relay.onorca.dev`).

- La Mac solo se conecta a **un dominio de Hugo** (su cuenta de Cloudflare). Nunca vuelve a `login.onorca.dev`: la Fase 2 sigue en pie.
- No necesita cuenta de Orca. La Mac firma ella misma su permiso para usar el relay.
- Primero con la **app oficial de Orca** de las tiendas. Si no se deja, se hace el fork de la app móvil (Hugo ya lo planea).

**No cambia:** Tailscale sigue siendo el camino para los servidores propios (la MSI, una máquina vieja), que se ven en el chat de Zotz como hosts remotos. El relay es solo para el teléfono. El relay de avisos del tablero (`zotz-relay`, [`RELAY.md`](../guias/RELAY.md)) es otra cosa y no se toca.

## 2. Cómo lo hace Orca hoy

Investigado el 2026-11-29 en el código (el servidor del relay viene en `cloud/`, licencia MIT).

1. **Login** OAuth contra `login.onorca.dev`; la sesión trae el permiso `relay.use` (`src/main/runtime/mobile-cloud-relay/authentication/relay-auth-context.ts`).
2. **Token:** `POST /v1/desktop/auth/relay-token` cambia el login por un JWT ES256. Ese servidor **no está en el repo**; el relay solo valida la firma contra un JWKS (`cloud/apps/relay-edge/src/jwt.ts`).
3. **Asignación:** `POST {director}/v1/assign` devuelve la `cellUrl` y el `assignmentEpoch` (`src/main/runtime/mobile-cloud-relay/director/relay-http-client.ts`).
4. La Mac abre un WebSocket de control a la celda; el teléfono escanea un QR con la URL del director, la celda y la llave pública de la Mac, y abre su propio WebSocket. La celda une los dos. Todo va **cifrado de punta a punta** con la llave de la Mac (`e2eeFraming: 2`): el relay no puede leer nada.

Lo que ya sirve tal cual:

- **`cloud/apps/relay-edge`**: la celda en Cloudflare Workers con Durable Objects (`HostRelay`, `SpliceRelay`), con WebSockets en hibernación (no cobran mientras están quietos). Su backend `object` guarda todo en la SQLite de cada Durable Object, **sin Postgres**. Acepta el JWKS en línea (`RELAY_JWKS`).
- **Escritorio:** las URLs se cambian por entorno (`ORCA_CLOUD_API_URL`, `ORCA_CLOUD_RELAY_TOKEN_URL`, `ORCA_RELAY_URL` en `src/main/orca-profiles/cloud-auth/profile-cloud-auth-config.ts`). No hay pinning de certificados ni dominios fijos; solo pide origen `https:`.
- **App móvil:** el QR se valida con `src/shared/remote-runtime/pairing/mobile-relay-pairing-offer.ts`, que acepta cualquier origen `https`. En `mobile/src` no hay lista de dominios de Orca.

Lo que falta:

- **Director:** `relay-edge` solo acepta un host si un director le manda la asignación firmada (`/__admin/assign`, con `ADMIN_SIGNING_KEY`), y no sirve `/v1/assign` ni `/v1/resolve`, que el teléfono también llama (`mobile/src/transport/relay/mobile-relay-resume-director.ts`).
- **Emisor del token:** sin cuenta de Orca no hay quién dé el JWT.

## 3. Diseño

### 3.1 Cloudflare: un Worker `zotz-mobile-relay`

- Nueva app `cloud/apps/zotz-mobile-relay` que **importa sin cambios** las clases y rutas de `relay-edge` (backend `object`) y le agrega un **mini-director**: `POST /v1/assign` y `POST /v1/resolve` para un solo usuario. El director firma la asignación con `ADMIN_SIGNING_KEY` y se la entrega al Durable Object del host en el mismo Worker. Así `relay-edge` queda idéntico a upstream y los syncs con Orca no chocan.
- El director y la celda viven en el mismo origen: `relay.<dominio de Hugo>` (§6), o `https://zotz-mobile-relay.<subdominio>.workers.dev` mientras tanto.
- **Quién puede entrar:** solo JWT firmados por llaves que estén en `RELAY_JWKS` (la de la Mac de Hugo; otra Mac personal sumaría su llave). Cualquier otro host recibe 401.
- Secretos con `wrangler secret put`: `ADMIN_SIGNING_KEY` y `RELAY_JWKS`. Lo demás va en `wrangler.jsonc`.

### 3.2 Zotz: modo "relay propio"

- **Ajustes → Teléfono → Relay propio:** URL del relay y un botón **Conectar**. Apagado por defecto.
- Al conectar, Zotz genera una llave ES256 de esta Mac, guardada en el llavero del sistema (como los tokens del relay del tablero). La llave pública se muestra como JWKS para pegarla en el Worker; un comando de la CLI la imprime.
- Con el modo encendido, el paso 2 de §2 lo hace la Mac: firma el JWT `host-control` con su llave en vez de pedirlo a Orca. Los pasos 1 (login) y la sesión de Orca no se usan.
- **Política de red:** `isZotzCloudFeatureAllowed('relay')` se abre **solo** hacia el origen configurado. `login` sigue cerrado. Si alguien quita el modo, todo vuelve a estar apagado.
- Código nuevo en `src/main/zotz/mobile-relay/` y enganches de pocas líneas en el arranque del relay de upstream (`main-process-relay-startup.ts`, `relay-session-broker.ts`).
- El QR de vincular teléfono sale con la URL del relay propio. Lo demás (cifrado, lo que ve el teléfono) es el código de upstream.

### 3.3 Notificaciones push

Con la app oficial, los avisos al teléfono solo pueden salir por `push.onorca.dev`, que la Fase 2 ya deja abierto. Se quedan así. Push propio solo llega con el fork de la app (llave APNs propia, Firebase y `cloud/apps/push`).

## 4. Fases

0. **Prueba de viabilidad** (antes de todo lo demás). Worker de prueba en la cuenta de Cloudflare de Hugo con `relay-edge` + mini-director; una instancia dev de Zotz con las variables `ORCA_*` apuntando ahí y un JWT firmado a mano; vincular la **app oficial** del iPhone de Hugo por QR y mandar una tarea desde el teléfono con datos móviles. **Si la app oficial no conecta, se para aquí** y se decide el fork con Hugo.
1. **Worker definitivo** `zotz-mobile-relay`: director, secretos, pruebas (asignar, reconectar, host desconocido rechazado) y despliegue.
2. **Modo en Zotz:** llave local, JWT local, política de red, ajustes, CLI y QR.
3. **Guía** `guias/RELAY-MOVIL.md` y bitácora.

Las fases 1 a 3 van en un solo PR, como pide Hugo.

## 5. Riesgos

- **El protocolo cambia en la app oficial** (`e2eeFraming`, códigos de cierre): el relay propio puede dejar de servir de un día a otro. Al traer cambios de Orca se revisa `cloud/packages/relay-contract` y se actualiza el Worker en el mismo sync.
- **Mantener el modo sin login** en cada sync con Orca: va en archivos `zotz-*` con enganches mínimos para que el conflicto sea pequeño.
- **Una sola celda:** si el Worker se cae, el teléfono no ve la Mac hasta que vuelva. Para un usuario basta.
- **Costos:** el plan gratis de Workers y Durable Objects; las conexiones quietas no cuentan por la hibernación. Se mide en la fase 0.

## 6. Decisiones (Hugo, 2026-11-29)

- **Dominio:** un `.tech` que Hostinger regala el primer año, el mismo de la landing (por ejemplo `zotz.tech`: el sitio en la raíz, el relay móvil en `relay.` y el del tablero en `hooks.`). Sus DNS pasan a Cloudflare (plan gratis) para poner los Workers como dominios propios. Mientras llega, la fase 0 corre en `workers.dev`; cambiar de URL solo pide volver a escanear el QR en el teléfono. Ojo: la renovación de `.tech` después del primer año es cara; revisar el precio antes de canjearlo.
- **Solo la Mac es host del relay.** Los servidores propios (la MSI) siguen por Tailscale y el teléfono los ve **a través de la Mac**, como ya hace upstream (`src/main/runtime/mobile-desktop-relay/mobile-desktop-relay.ts`: un socket por teléfono y servidor configurado). La MSI no lleva llave ni se vincula al teléfono.
- **Para qué es el teléfono:** lo mismo que en Orca: ver conversaciones y mandar un fix o una tarea rápida mientras la Mac está prendida.

## 7. Cómo quedó (fases 0 a 3, 2026-11-29)

Guía de uso: [`RELAY-MOVIL.md`](../guias/RELAY-MOVIL.md). Diferencias con §3:

- **Política de red:** `isZotzCloudFeatureAllowed('relay')` **no** se abre. El relay de Orca y `login` siguen cerrados siempre; el relay propio pasa por otra compuerta, `isZotzOwnRelayRequestAllowed`, que solo deja pasar el origen configurado (nunca un host de Orca). Apagar el ajuste la cierra.
- **Enganches:** solo `main-process-relay-startup.ts` (arma y rearma el servicio de upstream cuando cambia el ajuste) y dos opciones en `desktop-relay-service.ts` (`readContext`, `fetch`). `relay-session-broker.ts` no se tocó.
- **Identidad fija:** el JWT de la Mac lleva `sub: "zotz"`. Así, rotar la llave no cambia la cuenta del host en el Worker. La de la fase 0 (`zotz-<kid>`) sí cambió una vez: el teléfono vinculado en la fase 0 tiene que volver a escanear.
- **Conectar prueba la llave:** `/health` y un `POST /v1/assign` con JWT válido y cuerpo vacío. El director revisa el token antes que el cuerpo, así que 400 = llave aceptada y 401 = falta en `RELAY_JWKS`, sin asignar nada.
- **cellUrl:** si `/v1/assign` devuelve una celda de otro origen, Zotz la rechaza (el socket de control no pasa por `fetch`).
- **Selector del QR:** con el relay propio encendido, la opción "Orca Relay" se llama "Relay propio" y no pide iniciar sesión.
- **Worker:** sin cambios de código desde la fase 0. `pnpm test:e2e` lo prueba contra los objetos reales (workerd local o el desplegado): host desconocido rechazado, `/v1/resolve` con un resume token real y reconexión tras reiniciar el escritorio sin volver a vincular.
- **Sondeo de regiones:** upstream pide `/v1/regions`, recibe 404 y sigue sin región. Inofensivo; no se agregó la ruta.
