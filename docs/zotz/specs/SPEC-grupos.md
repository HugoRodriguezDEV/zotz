# Spec — Grupos de conversaciones, hijos y arrastrar

Un **grupo** es una tarea en conjunto que cruza proyectos y máquinas: "Agenda de citas" junta la conversación del panel, la del backend y la de móvil, que trabajan juntas y se escriben. Los **proyectos** no cambian: siguen sirviendo para ver un solo repo. Rama: `zotz-grupos`. Reglas del fork: [`PLAN.md`](../PLAN.md).

## 1. Lo que ya existe (verificado 2026-11-23)

- **Los enlaces ya son grupos.** `settings.zotzConversationLinks: ZotzLinkGroup[]` guarda grupos de miembros `{ hostId, path }`; una conversación está en un solo grupo (`findZotzLinkGroup`). Al cambiar un grupo, `commitZotzLinks` avisa a cada miembro con `zotz.links.setPeers` y los agentes aprenden a escribirse ([`SPEC-enlaces-entre-conversaciones.md`](./SPEC-enlaces-entre-conversaciones.md)).
- **Los mensajes guardan remitente y destinatario.** `zotz.links.messages` devuelve los correos del grupo; el panel de Enlaces ya los lista.
- **Orca ya registra padre e hijo** (`worktreeLineageById`, `--parent-worktree`, inferencia por cwd o sesión). Pero la guía de la CLI (`orca skills get orca-cli`, "Full Handoffs") manda usar `--no-parent` en cada entrega, así que hoy no queda nada: `marca-avena-pagina`, creada por el agente de `tautog`, tiene `cliProvenance.startupAgent` y ningún padre.
- **La barra de Zotz no arrastra.** `ZotzProjectSidebar` no tiene drag; el de upstream (`worktree-list/drag/`) es de la barra de Orca.

## 2. Decisiones (Hugo, 2026-11-23)

- **Nada se duplica.** Una conversación que está en un grupo sale solo en el grupo, no en su proyecto.
- **Un solo grupo por conversación.**
- **Los hijos entran solos al grupo del padre.**
- **Todo se arrastra.** Las conversaciones se pueden agarrar y soltar donde se quiera; soltar sobre un grupo la agrega.

## 3. Diseño

### 3.1 Grupo = enlace con nombre

- `ZotzLinkGroup` gana `name: string` y `order: number` (opcionales para leer settings viejos; un grupo sin nombre se muestra como "Grupo sin nombre"). Un grupo puede existir con un solo miembro o vacío recién creado.
- Estar en el grupo = estar enlazado. Agregar o quitar un miembro pasa por `commitZotzLinks`, así que los agentes se enteran igual que hoy.
- Se guarda en el mismo setting, en la máquina del usuario, **y además en cada máquina con conversaciones del grupo** (§3.6), para que toda computadora pareada con ese servidor lo vea. Los miembros de un servidor siguen funcionando como en los enlaces cruzados.

### 3.2 Barra lateral

- Sección **Grupos** arriba de **Proyectos**, con botón `+` "Nuevo grupo" (pide nombre).
- Cada grupo: encabezado con nombre, menú (Renombrar, Eliminar grupo: los miembros vuelven a su proyecto y se desenlazan) y sus conversaciones, con la etiqueta del proyecto en la segunda línea (`tautog · avena-argos`).
- `buildZotzProjectSections` deja fuera a quien esté en un grupo.
- Grupo vacío: texto "Arrastra conversaciones aquí".

### 3.3 Hijos

- **Registrar quién creó a quién.** En `cliProvenance.zotzParentWorktreeId` del worktree nuevo (viaja con su metadata a todas las ventanas, sin store ni RPC nuevos). Se escribe al crear un worktree desde la CLI cuando la llamada trae `ORCA_AGENT_SESSION_ID` (la sesión del agente que crea) y esa sesión vive en otro worktree del mismo host. Es independiente del linaje de Orca: `--no-parent` sigue significando "rama no apilada", y el hijo se registra igual.
- **Entregas con `orchestration worker-start`.** Ese camino crea el worktree sin procedencia de CLI, así que el padre (la conversación que despacha) se escribe justo después de crear (`recordZotzWorkerCreator`), con `new-child` y con `new-top-level --repo`. Se escribe después y no al crear porque una creación marcada como CLI fija el nombre generado y apagaría el renombrado por primer trabajo.
- **Se ve colgando del padre**, con sangría y una línea guía, dentro del grupo o del proyecto donde esté el padre. Un hijo de otro proyecto también cuelga del padre (no sale en su proyecto). Archivar al padre no archiva a los hijos; si el padre deja de verse, el hijo vuelve a su lugar normal.
- **Herencia de grupo.** Si el padre está en un grupo, el hijo entra al grupo al crearse, con `commitZotzLinks`.
- **Crear directo en un grupo.** El agente puede crear una conversación en el grupo por nombre: `zotz worktree create … --group "Agenda de citas"` (flag nuevo, enganche mínimo en el comando). Sin flag, aplica la herencia.

### 3.4 Arrastrar

- Cualquier fila de conversación se agarra (pointer drag, con indicador de destino del styleguide).
- Destinos:
  - Encabezado o lista de un grupo → entra a ese grupo (sale del anterior si tenía).
  - Su propio proyecto → sale del grupo.
  - Otra posición dentro de un grupo → reordena (`members`). Los grupos también se reordenan arrastrando su encabezado (`order`). Los proyectos siguen ordenados por actividad reciente.
  - Otro proyecto → no se permite (el worktree es de su repo); el indicador lo marca y el tooltip lo explica.
- Los hijos se mueven con su padre.
- Teclado: el menú de la fila gana "Mover a grupo…" para lo mismo sin arrastrar.

### 3.5 Vista del grupo (quién habla con quién)

- El panel derecho de Enlaces, con una conversación de un grupo abierta, muestra el grupo como mapa: un nodo por conversación (nombre corto, proyecto, estado del agente) y una línea por par que se ha escrito, más gruesa con más mensajes.
- La línea se anima unos segundos cuando llega un mensaje nuevo; clic en una línea filtra la lista de mensajes a ese par. Debajo sigue la lista actual.
- Los hijos se dibujan unidos a su padre con línea punteada.

### 3.6 El grupo vive también en el servidor (2026-12-10)

Antes el grupo solo existía en la máquina donde se creó: otra computadora pareada con la Katana veía las conversaciones sueltas. Ahora:

- **Store por host** `zotz-groups.json` (`src/main/zotz/groups/zotz-group-store.ts`) con RPC `zotz.groups.list` y `zotz.groups.save` (capability `zotz.groups.v1`, permiso `workspace`). Las rutas son las del propio host (`self`); las conversaciones de un cliente se guardan como `external` con el `zotzDeviceId` de ese cliente, su máquina (hostname, o el nombre que el usuario le puso), nombre corto y título.
- **Cada cliente sincroniza** cada 10 s y justo después de un cambio (`use-zotz-group-sync.ts`) con cada servidor que tenga la capability y con su propia máquina (así un grupo creado en la propia Katana también llega a su store). Cada grupo lleva `updatedAt`: gana la versión más nueva. Los borrados viajan como `deleted` (se olvidan a los 30 días). Lógica pura en `zotz-group-sync.ts` y `applyZotzHostGroupChanges`.
- **Cada cliente es dueño de sus conversaciones locales**: al adoptar una versión más nueva del servidor conserva las suyas tal como las tiene. Las de otra computadora salen en el grupo atenuadas, con su máquina, y no se abren ("está en MacBook; ábrela ahí").
- **Avisos a los agentes**: quien hace el cambio avisa como siempre; un miembro del servidor también conoce a los externos (`reply-only`). Al adoptar un cambio ajeno, cada cliente avisa solo a sus conversaciones locales.
- Un grupo que se queda sin conversaciones de un servidor se borra de ese servidor; en los demás clientes queda con sus conversaciones locales, si tiene.
- Servidor sin `zotz.groups.v1`: todo sigue como antes.

### 3.7 Sesión multiproyecto: padre e hijas (2026-12-10)

Una tarea que cruza repos (`~/work/qonda`: el repo orquestador con los repos de la app clonados dentro; `~/work/tedyc`: una carpeta con varios proyectos) se trabaja como un grupo con **un padre que manda** y una conversación hija por proyecto, cada una en un worktree nuevo de su repo (como cualquier conversación nueva).

- **Modelo:** `ZotzLinkGroup.leader` (un miembro, o un externo de otra computadora por `deviceId` + ruta). Viaja con la sincronización de §3.6 (`ZotzHostGroup.leader`).
- **Avisos por rol:** `zotz.links.setPeers` gana `lead` (esta conversación manda) y `group` (nombre); cada compañera puede venir con `lead: true`. El host guarda el rol junto a las compañeras y, si cambia, avisa otra vez. Al padre: planear, repartir con `send --to wt:<hija>` y cómo sumar un proyecto (`worktree create --repo … --group "<grupo>"`, `repo list`, `repo add`). A cada hija: trabajar solo en su proyecto, seguir las instrucciones del padre, reportarle y preguntarle antes de cambiar el alcance.
- **El agente que trae proyectos manda:** si una conversación crea otra con `--group <nombre>` y no está en ningún grupo, entra a ese grupo primero y queda como padre. Una hija que hereda el grupo de su creadora hace padre a la creadora si el grupo no tenía. Así funciona también desde una carpeta como `tedyc` (su chat crea las hijas en `gesco`, `piaa-back`…).
- **A mano:** menú de la conversación → "Marcar como padre del grupo"; la fila del padre lleva una corona.
- **Nuevo grupo:** con dos o más proyectos marcados, el diálogo deja elegir la conversación padre. El padre recibe la tarea; las hijas arrancan esperando sus instrucciones.
- **Guía de agentes:** sección "Multi-project session" en `orchestration/references/messaging-and-gates.md`.

## 4. Fases (un PR cada una)

1. [x] **Grupos con nombre** (3.1, 3.2) y "Mover a grupo…" en el menú.
2. [x] **Arrastrar** (3.4).
3. [x] **Hijos** (3.3): registro en el create, anidado, herencia y `--group`.
4. [x] **Vista del grupo** (3.5).
5. [x] Arrancar un grupo de un jalón: una tarea, varios proyectos, una conversación por proyecto ya agrupadas (diálogo de "Nuevo grupo").

## 5. Preguntas abiertas

- ¿Los grupos deben verse también desde el teléfono? Entre computadoras ya se ven (§3.6). En el teléfono no mientras se use la app oficial de Orca, que no conoce los grupos de Zotz (decisión abierta 2 del `PLAN.md`).
