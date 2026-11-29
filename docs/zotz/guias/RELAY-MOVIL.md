# Relay móvil propio (`zotz-mobile-relay`)

Spec: [`SPEC-relay-propio.md`](../specs/SPEC-relay-propio.md). Código: `cloud/apps/zotz-mobile-relay` (Worker) y `src/main/zotz/mobile-relay/` (Zotz).

La app de Orca del teléfono ve esta Mac **desde cualquier red** (datos móviles, el Wi‑Fi de un café) por un Worker de Cloudflare en tu cuenta. Sin cuenta de Orca y sin pasar por `login.onorca.dev` ni `relay.onorca.dev`. Viene **apagado**.

![Ajuste de relay propio](../capturas/relay-movil/ajuste-registrado-claro.png)

## Qué es y qué no

```
Teléfono ──WebSocket──▶ Worker zotz-mobile-relay (Cloudflare) ◀──WebSocket── Mac (Zotz)
                         director propio + celda de relay-edge
```

- El Worker solo une dos sockets. Todo va **cifrado de punta a punta** con la llave de la Mac (`e2eeFraming: 2`): el relay no puede leer comandos ni salidas.
- Solo entran hosts cuyo JWT esté firmado por una llave de `RELAY_JWKS`. Cada Mac tiene su llave ES256, sellada en el llavero del sistema (`zotz-mobile-relay-secrets.json`, modo 600); a la red solo sale la mitad pública.
- Zotz habla **solo** con el origen configurado. Con el ajuste apagado, el relay móvil no sale a ningún lado. `push.onorca.dev` (avisos push de la app oficial) sigue abierto, como decide la Fase 2.

**Frente a Tailscale:**

|                      | Relay propio                              | Tailscale                             |
| -------------------- | ----------------------------------------- | ------------------------------------- |
| En el teléfono       | Solo la app de Orca                       | App de Tailscale encendida            |
| Ruta                 | Por Cloudflare (cifrado de punta a punta) | Directa, punto a punto                |
| Para qué             | El teléfono, desde cualquier red          | Los servidores propios (la MSI) y LAN |
| Servidores de la Mac | El teléfono los ve **a través de la Mac** | Se ven directo                        |

El QR lleva los dos caminos: el relay y el directo por Tailscale (`ws://100.x…`). El teléfono usa el directo cuando lo alcanza y el relay cuando no.

## 1. Desplegar el Worker

Requisitos: cuenta de Cloudflare (plan gratis) y `npx wrangler login` hecho una vez.

```bash
cd cloud && pnpm install --frozen-lockfile
cd apps/zotz-mobile-relay
npx wrangler deploy
```

Imprime la URL, por ejemplo `https://zotz-mobile-relay.<tu-subdominio>.workers.dev`.

La llave del director hacia la celda (secreto interno del Worker, mínimo 32 caracteres). Guárdala en un archivo propio, nunca en el repo:

```bash
mkdir -p ~/.zotz-mobile-relay && chmod 700 ~/.zotz-mobile-relay
openssl rand -base64 36 | tr -d '\n' > ~/.zotz-mobile-relay/admin-signing-key
npx wrangler secret put ADMIN_SIGNING_KEY < ~/.zotz-mobile-relay/admin-signing-key
```

## 2. Poner la llave pública de la Mac

Con Zotz abierto:

```bash
zotz mobile-relay jwks | npx wrangler secret put RELAY_JWKS
```

El comando crea la llave la primera vez e imprime solo la parte pública. También está en _Ajustes → Móvil → Relay propio → Copiar JWKS_. Para sumar otra Mac, junta sus `keys` en un solo `{"keys":[…]}` y vuelve a hacer `secret put`.

## 3. Conectar en Zotz

_Ajustes → Móvil → Relay propio_: pega la URL del Worker → **Conectar**. Antes de guardar, Zotz pregunta `/health` y prueba que el Worker acepte la llave de esta Mac; si no, dice por qué y no guarda nada.

Estados: **Registrado** (la Mac tiene su socket de control en el Worker), **Listo** (se conecta cuando un teléfono lo necesita: al generar un QR o con teléfonos vinculados), **Conectando…**, **Apagado**. **Desconectar** cierra el socket y vuelve a cerrar la red del relay; el bote de basura además olvida la URL. La llave se queda en el llavero, así que al volver a conectar no hay que tocar `RELAY_JWKS`.

## 4. Vincular el teléfono

1. Instala la app de Orca (App Store o el APK de Android).
2. En _Ajustes → Móvil → Vincular un teléfono_, elige **Relay propio** y **Generar código QR**.
3. Escanéalo en la app (_Pair Desktop_). El código dura 10 minutos y se renueva solo mientras la pantalla está abierta.
4. Para probar que va por el relay: teléfono con datos móviles y Tailscale apagado.

Si cambias la URL del relay (por ejemplo al pasar a un dominio propio), vuelve a escanear el QR.

## Problemas comunes

| Síntoma                                                   | Causa y arreglo                                                                                                                                                                                                                                                        |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "El relay rechazó la llave de esta computadora"           | `RELAY_JWKS` no tiene la llave de esta Mac. Repite el paso 2.                                                                                                                                                                                                          |
| "Esa dirección no responde como un relay de Zotz"         | La URL no es el Worker (o le falta desplegar). Prueba `curl https://<worker>/health`: debe dar `{"ok":true,…}`.                                                                                                                                                        |
| "Este sistema no puede cifrar la llave del relay"         | El llavero está bloqueado o no hay almacén de secretos (Linux sin keyring). Zotz nunca guarda la llave en claro.                                                                                                                                                       |
| La app del teléfono no muestra la Mac después de escanear | La app de la tienda exige que el escritorio anuncie `mobileWeb.bundle.v1`, que sale de `out/mobile-web`. Las versiones empaquetadas ya lo traen; en una build de desarrollo corre `pnpm -C mobile install --frozen-lockfile && pnpm build:mobile-web` y reinicia Zotz. |
| El QR no funciona                                         | Caducó (10 min). Genera otro.                                                                                                                                                                                                                                          |
| Tras cambiar de llave el teléfono ya no conecta           | Una llave o cuenta nueva reinicia las credenciales del host en el Worker: vuelve a escanear el QR.                                                                                                                                                                     |
| Logs del Worker                                           | `npx wrangler tail zotz-mobile-relay`.                                                                                                                                                                                                                                 |

Para revisar el Worker de punta a punta sin teléfono: `pnpm test:e2e` en `cloud/apps/zotz-mobile-relay` (workerd local), o contra el desplegado con `E2E_URL`, `E2E_HOST_KEY_FILE` (una llave privada JWK que esté en `RELAY_JWKS`) y `E2E_ADMIN_KEY_FILE`.

## Costos (plan gratis de Cloudflare)

Con un usuario y una Mac, el uso queda muy por debajo de los límites diarios del plan gratis de Workers y Durable Objects (cifras de noviembre de 2026; revisa la página de precios de Cloudflare antes de contar con ellas):

- **Requests:** 100 000 al día entre el Worker y los Durable Objects. Cada conexión y cada asignación cuenta una; los mensajes por WebSocket cuentan a razón de 20 por request.
- **Duración de Durable Objects:** los sockets usan _hibernación_, así que una Mac conectada sin tráfico no consume duración.
- **Almacenamiento:** el SQLite de cada Durable Object guarda la asignación y las credenciales de los teléfonos: unos pocos KB.

Si un día se pasa del límite, Cloudflare corta las requests de ese día (no cobra en el plan gratis) y el teléfono vuelve a ver la Mac al día siguiente o por Tailscale.
