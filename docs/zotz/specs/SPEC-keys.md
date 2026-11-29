# Spec — Keys por conversación

**Reglas del fork:** [`PLAN.md`](../PLAN.md). Decisiones de Hugo del 2026-11-29.

## 1. Qué queremos

Guardar las credenciales de trabajo (API keys, tokens y sesiones de servicios como Cloudflare, GitHub o Vercel) **una vez, en Zotz**, y decidir **por conversación** cuáles puede usar su agente y por cuánto tiempo. Como hace Conductor, pero valiendo para cualquier conversación, local o en un servidor propio.

- Las keys se configuran **solo desde Zotz** (Ajustes o la CLI `zotz`), nunca editando archivos sueltos.
- Una conversación solo ve las keys que tiene permitidas, y solo mientras el permiso dura.
- El valor nunca se escribe en ajustes, logs, historial ni transcripciones.

## 2. Dar de alta una key

Dos formas, desde **Ajustes → Keys** o desde la CLI:

1. **Key simple** (token o API key): `zotz keys add STRIPE_KEY` pide el valor sin mostrarlo. En Ajustes, un campo de contraseña. El nombre es el de la variable de entorno con que la verán los comandos.
2. **Login de un servicio:** `zotz keys login cloudflare -- npx wrangler login`. Zotz corre el comando **tal cual** (se abre el navegador, autorizas), pero con una carpeta de configuración privada (`HOME`/`XDG_CONFIG_HOME` y las variables propias del servicio apuntando a una carpeta de Zotz). Al terminar, lo que el servicio guardó queda dentro de Zotz con el nombre `cloudflare`. Funciona igual con `gh auth login`, `vercel login`, `gcloud auth login`. Las recetas de los servicios conocidos (qué variable de configuración usa cada uno) van en una tabla; para uno desconocido basta con `HOME`.

**Ajustes → Keys** lista nombre, tipo (simple o login), máquina donde vive, fecha de alta y en qué conversaciones está permitida. Permite renombrar, reemplazar el valor, volver a hacer login y borrar (borrar quita también todos los permisos).

## 3. Permitir una key en una conversación

- **Chat Settings** (el botón de engrane de cada conversación): una sección **Keys** con un switch por key y su duración.
- **Duración** al prender un switch: 1 hora, **6 horas (por defecto)**, 1 día, sin vencimiento o personalizada. Al vencer, el switch se apaga solo.
- **Desde el chat:** el agente corre `zotz keys request cloudflare --reason "desplegar el relay"` y en el chat aparece una tarjeta "Esta conversación pide acceso a `cloudflare` para desplegar el relay" con **Permitir** (con la duración) y **Negar**. El agente ve la respuesta, nunca el valor. `zotz keys list` le dice qué nombres existen, para pedir el correcto.
- El permiso es de **esa conversación** (su worktree o carpeta en esa máquina) y sobrevive a reinicios hasta que vence.

## 4. Usar una key

- `zotz keys run STRIPE_KEY cloudflare -- <comando>` corre el comando con las keys permitidas: las simples como variables de entorno y las de login con su carpeta de configuración puesta en una carpeta temporal (modo 600) que se borra al terminar. Una key no permitida o vencida falla con un mensaje claro que sugiere `zotz keys request`.
- La guía de agentes (skill `zotz`) explica que las credenciales se usan siempre por `zotz keys run`, nunca leyéndolas.
- **Tachado:** si el valor de una key aparece en la salida de una terminal o en un mensaje del chat, Zotz lo muestra como `•••• STRIPE_KEY` antes de guardarlo o enviarlo.

**Límite honesto:** un agente con permiso puede correr comandos con la key y, si se lo propone, leer su valor (por ejemplo `echo $STRIPE_KEY` dentro de `zotz keys run`). Lo que Zotz garantiza es que solo las conversaciones permitidas, y solo durante el permiso, la reciben; y que el valor no queda guardado en ningún lado de Zotz fuera de la bóveda.

## 5. Dónde viven

- **En la máquina donde se dieron de alta**, cifradas con el llavero del sistema (`safeStorage`, como los tokens del relay del tablero), en un archivo de Zotz con modo 600. Una key creada en la Mac vive en la Mac; una creada en un servidor (la MSI) vive en el servidor.
- **Entre máquinas:** una conversación que corre en un servidor puede usar una key de la Mac (y al revés) si tiene permiso. La key viaja **solo por la conexión pareada de Zotz** (la tailnet), cifrada, al momento de `zotz keys run`, y queda en memoria; nunca se guarda del otro lado. Ajustes → Keys muestra las de todas las máquinas pareadas, marcadas con su máquina.
- Nada pasa por servicios de terceros.

## 6. Fases

1. **Bóveda y CLI:** almacenamiento cifrado por máquina, `zotz keys add|list|remove|login|run`, recetas de login (Cloudflare, GitHub, Vercel, Google Cloud) y tachado en terminales.
2. **Permisos:** registro de permisos por conversación con vencimiento, `zotz keys request`, tarjeta en el chat, sección Keys en Chat Settings.
3. **Ajustes → Keys** y uso entre máquinas por RPC del runtime (capacidad nueva `zotz.keys.v1`).
4. **Guía** `guias/KEYS.md` y bitácora.

Todo en un solo PR, como pide Hugo.

## 7. Preguntas abiertas

- ¿El tachado también aplica a la app móvil (lo que ve el teléfono por el relay)? Propuesta: sí, porque se tacha antes de salir de la máquina.
- ¿Conviene una lista de keys "siempre permitidas" para conversaciones nuevas de un proyecto? Propuesta: no en v1.
