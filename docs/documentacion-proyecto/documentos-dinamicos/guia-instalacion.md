# Instalación permanente de Atalaya

Cómo dejar Atalaya funcionando en una computadora sin `npm run dev`: arranca al encender, se relanza si se cae y se actualiza a mano, cuando quieras, desde `main` (`npm run actualizar`). Corresponde a los escalones A y B de [ADR-004](adr/ADR-004-hosting-y-acceso.md). Todo escucha solo en `127.0.0.1`. Para abrirla desde fuera del equipo, ver [Publicarla con Cloudflare](#publicarla-con-cloudflare).

La guía habla de «la persona que instala»: todo lo propio de cada instalación (dominio, sitio de Jira, repositorio) va en su `.env`, nunca en el código. La [tabla de variables](#variables-del-env) las lista todas, con su valor por defecto y si son obligatorias. `<su-dominio>` es el dominio que elija.

La separación en cuentas de Windows está instalada y en uso en un equipo. El instalador comprueba los permisos y no instala las tareas si algo no da bien.

## Cómo queda

- Un **clon aparte** en `main`, fuera de `C:\Users`, con su propio `.env` y su propia base.
- La tarea **Servicio** corre al encender el equipo, sin iniciar sesión, con la cuenta `atalaya-servicios`, y se vuelve a lanzar si se cayó. Mantiene vivos el gateway (que sirve la web en `http://127.0.0.1:3001`) y las herramientas.
- **Nada se actualiza solo.** Cuando quieras una versión nueva, corres `npm run actualizar` en una consola normal (ver [Actualizaciones](#actualizaciones)). No hay tarea ni cuenta de actualización.
- La cuenta `atalaya-servicios` no es administradora ni puede iniciar sesión.
- El servicio [copia la base una vez por día](#respaldos-de-la-base) en una carpeta fuera del clon.

## Quién puede qué

| Carpeta del clon         | `atalaya-servicios` | Tu usuario |
| ------------------------ | ------------------- | ---------- |
| Código, `.git`, `.env`   | Lee                 | Todo       |
| `data/` (base y logs)    | Escribe             | Todo       |
| `operacion/actualizador` | Lee                 | Todo       |
| `operacion/control`      | Lee                 | Todo       |

Fuera del clon, en la carpeta de respaldos, `atalaya-servicios` escribe y tu usuario tiene todo. La carpeta es del administrador y tiene su propia `ancla.txt`.

El servicio y la actualización no se hablan por un canal: dejan archivos, cada uno donde solo él puede escribir. Un servicio comprometido no puede cambiar el código que se ejecuta ni tocar el estado de la actualización. Además, el instalador niega tu perfil a la cuenta del servicio y le impide crear carpetas por encima del clon (Node busca módulos ahí).

En `data/` escribe el servicio, así que lo que haya ahí puede ser un enlace plantado. Por eso:

- Con el servicio instalado, la actualización no escribe en `data/`: la base la restaura el propio servicio, a pedido y con sus permisos.
- `data/ancla.txt` es del administrador y las cuentas no pueden borrarlo. Mientras exista, `data/` no se puede convertir en un enlace. No lo borres.
- Como administrador, `servicio:comprobar` detiene primero los procesos de las cuentas y revisa que no haya enlaces.
- Con los servicios detenidos (pausa o `servicio:detener`), el servicio termina cualquier otro proceso de su cuenta y lo avisa en `servicio.log` con `ATENCIÓN`.
- Solo SYSTEM y los administradores pueden crear tareas en la carpeta `\Atalaya\` del Programador. El instalador quita las tareas de las cuentas que no creó él.
- Git se usa por su ruta en `C:\Program Files\Git`, sin buscarlo en el PATH, y la comprobación revisa que las cuentas no puedan escribir en las carpetas del PATH.
- El gateway rechaza los pedidos cuyo `Host` no sea `127.0.0.1` o `localhost` (o el dominio publicado, con Access configurado): así una página web no puede usarlo con DNS rebinding.

## Lo que esto no cubre

- **Todo lo que llegue a `main` se ejecuta en este equipo,** con acceso a los tokens del `.env` y, cuando corres comandos o el MCP desde el clon, con tu usuario. Incluye las dependencias que se fusionen desde Dependabot. La actualización no verifica firmas: cualquiera con tu cuenta de GitHub o con un token que pueda fusionar (incluido el de `gh` que usan los agentes) puede llevar código a `main`. Mantén la protección de `main` (PR obligatorio y chequeos en verde) y el doble factor en GitHub. La actualización es siempre manual: solo corre cuando ejecutas `npm run actualizar`, así que puedes mirar qué hay en `main` antes de instalarlo.
- **Un servicio comprometido sigue leyendo el `.env` y la base** y puede salir a la red. Da a los tokens los permisos mínimos y una fecha de vencimiento.
- Las dos cuentas leen lo que cualquier cuenta local pueda leer fuera de tu perfil. Guarda ahí fuera solo lo que no te importe que lean.
- Varias instalaciones en el mismo equipo comparten las dos cuentas.

## 1. Requisitos

- Node.js 24 o superior **instalado para todos los usuarios**, en `C:\Program Files` (el instalador MSI oficial). Un `node.exe` dentro de tu perfil no sirve.
- Git instalado para todos los usuarios, en `C:\Program Files\Git` (el instalador oficial).

Comprobación: `(Get-Command node).Source` empieza con `C:\Program Files`, `node -v` muestra `v24` o más y `Test-Path 'C:\Program Files\Git\cmd\git.exe'` dice `True`.

## 2. Clonar

En una carpeta propia fuera de `C:\Users`, que no se use para desarrollar. En una consola de PowerShell **como administrador**:

```powershell
git clone <url-del-repositorio> C:\atalaya-prod
cd C:\atalaya-prod
icacls . /inheritance:r /grant:r "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)F" "$($env:USERNAME):(OI)(CI)F"
```

El último comando es necesario: una carpeta creada en `C:\` la puede modificar cualquier cuenta local.

Comprobación: `git status` dice que estás en `main` y sin cambios, e `icacls .` solo nombra a `SYSTEM`, `Administradores` y tu usuario.

## 3. Crear el `.env`

```powershell
Copy-Item .env.example .env
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
notepad .env
```

- `INTERNAL_TOKEN`: pega el valor que imprimió el segundo comando.
- `GITHUB_TOKEN`: un fine-grained PAT con los permisos que indica `.env.example`.
- `JIRA_BASE_URL`, `JIRA_EMAIL` y `JIRA_API_TOKEN`: las tres, o deja vacías las dos últimas.
- `UPDATE_REPO`: el repositorio de Atalaya desde el que actualizas, en la forma `owner/name`. Con él la web compara la versión instalada con su `main`; sin él lo avisa y no compara.
- `WEB_BASE_URL`: el origen del gateway, `http://127.0.0.1:3001` (el valor de ejemplo es el de desarrollo). Con él se arma el enlace al informe de cada revisión.
- `BACKUP_DIR`: déjala vacía para que las copias de la base vayan a `<clon>-respaldos` (por ejemplo, `C:\atalaya-prod-respaldos`). Si la cambias, usa una carpeta nueva o vacía, de un disco NTFS local y fuera de `C:\Users`.

El `.env` no se sube a Git. No lo copies a un chat, un correo ni una carpeta sincronizada sin cifrar.

Comprobación: `git status` sigue sin cambios.

## Variables del `.env`

Todas se leen una sola vez al arrancar, en el `config.ts` del servicio que las usa. Si falta una obligatoria o tiene mal el formato, el servicio no arranca y dice cuál es. Los valores por defecto son genéricos: todo escucha en `127.0.0.1`.

| Variable | Obligatoria | Por defecto | Qué es |
| --- | --- | --- | --- |
| `INTERNAL_TOKEN` | Sí | — | Secreto (32 caracteres o más) con el que el gateway habla con los servicios. |
| `SECRETS_BACKEND` | No | `env` | Dónde viven los secretos: `env` (este archivo), `machine` (archivo cifrado de la instalación permanente) u `os` (credenciales de tu usuario). |
| `GATEWAY_PORT` | No | `3001` | Puerto del gateway. |
| `PR_REVIEWER_PORT` | No | `3101` | Puerto del revisor de pull requests. |
| `DB_PATH` | No | `./data/atalaya.db` | Base de datos. |
| `BACKUP_DIR` | No | `<clon>-respaldos` | Carpeta de las copias de la base, fuera del clon. |
| `GITHUB_TOKEN` | No | — | Token de GitHub; sin él las funciones de GitHub avisan que falta. |
| `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN` | No (las tres o ninguna) | — | Sitio, cuenta y token de Jira. |
| `JIRA_OAUTH_CLIENT_ID`, `JIRA_OAUTH_CLIENT_SECRET` | No (las dos o ninguna) | — | App de Atlassian para conectar Jira desde la web (ver «Conectar Jira con OAuth»). |
| `JIRA_MAX_PAGES` | No | `20` | Páginas de 100 issues que se leen por búsqueda. |
| `JIRA_CACHE_TTL_SECONDS` | No | `300` | Segundos que se guardan los issues y sprints abiertos. |
| `MAX_INPUT_CHARS`, `MAX_FILE_CHARS` | No | `300000`, `30000` | Tamaño de referencia del texto de un PR (la web no lo usa) y tope del contenido de cada archivo. |
| `WEB_BASE_URL` | No | `http://127.0.0.1:5173` | Origen que sirve la web, para los enlaces a los informes. En la instalación permanente: `http://127.0.0.1:3001` o su dominio. |
| `ALLOWED_ORIGINS` | No | `http://127.0.0.1:5173,http://localhost:5173` | Orígenes con CORS en el gateway, separados por comas, sin ruta. Con acceso público se suma el dominio publicado. |
| `UPDATE_REPO` | No | — | Repositorio de Atalaya (`owner/name`) contra cuyo `main` se compara la versión instalada. |
| `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, `PUBLIC_HOSTNAME` | Solo para publicar (las tres o ninguna) | — | Equipo y aplicación de Cloudflare Access, y dominio publicado. |
| `ACCESS_ALLOWED_EMAIL` | Con publicación | — | Único correo que puede entrar por el dominio. Sin él, el acceso público queda cerrado. |
| `ACCESS_MCP_AUD` | No | — | Aplicación de Access de `/mcp`, para usar el MCP desde otra computadora. |

## 4. Primera instalación

```powershell
npm run actualizar
```

Instala las dependencias, compila y anota la versión instalada. Comprobación: la última línea es `Resultado: actualizada.` (el aviso de que el servicio no está corriendo es esperable).

## 5. Instalar las tareas

En una consola de PowerShell **como administrador**, dentro del clon:

```powershell
npm run servicio:instalar
```

Crea la cuenta del servicio y la carpeta de respaldos, ajusta los permisos y, antes de registrar la tarea, corre una comprobación con la cuenta. Cada línea debe empezar con `bien`; con alguna `FALLA` no se instala nada que quede corriendo.

Cada cuenta recibe una contraseña aleatoria nueva en cada instalación y en cada `servicio:comprobar`. No se muestra ni se escribe en ningún archivo: la guarda solo el Programador de tareas, en el almacén protegido de Windows, que únicamente leen SYSTEM y los administradores. Windows no deja registrar tareas sin contraseña (S4U) para otra cuenta, ni siquiera a un administrador. Aunque alguien la conociera, las cuentas no pueden iniciar sesión en pantalla, por escritorio remoto ni por la red.

Comprobaciones:

1. `npm run servicio:estado` informa `Salud: bien`.
2. `http://127.0.0.1:3001` abre la web, y recargar en `http://127.0.0.1:3001/configuracion` sigue funcionando.
3. `npm run servicio:tareas` muestra la tarea Servicio con su cuenta.
4. En una consola **normal**, `npm run actualizar` termina con `Resultado: sin-cambios.`

`npm run servicio:comprobar` (como administrador) repite la comprobación de permisos. Detiene el servicio unos segundos y lo vuelve a lanzar; si hay una actualización en marcha, no corre.

## 6. Energía del equipo

Para que Atalaya esté disponible, desactiva la suspensión con el equipo enchufado (consola como administrador):

```powershell
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
```

En una portátil, para que tampoco se suspenda al cerrar la tapa:

```powershell
powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0
powercfg /setactive SCHEME_CURRENT
```

Comprobación: `powercfg /query SCHEME_CURRENT SUB_SLEEP STANDBYIDLE` muestra `0x00000000` en corriente alterna.

**Ahorro de energía.** Mientras está activo, Windows demora la tarea Servicio. Al encender el equipo, déjalo unos minutos sin ahorro de energía para que Atalaya arranque.

**Inicio rápido de Windows.** Con el inicio rápido activo, apagar y encender puede no disparar el arranque; el disparador de cada minuto lo cubre. Para un arranque completo siempre, desactívalo en Panel de control → Opciones de energía → Elegir la acción de los botones.

### Encendido tras un corte de luz

- **Equipo de escritorio:** en el BIOS o UEFI, busca _Restore on AC Power Loss_ (o _AC Back_) y elige _Power On_. Comprobación: desenchufa el equipo apagado, enchúfalo y debe encender solo.
- **Portátil:** casi ninguna tiene esa opción. La batería cubre los cortes breves; tras uno largo hay que encenderla a mano.

Después de encender no hace falta iniciar sesión.

## 7. Claude Code (MCP)

Registra el servidor MCP apuntando a este clon (ver el README, _Servidor MCP_):

```powershell
claude mcp add --scope user --transport stdio atalaya -- node <ruta-del-repo>\gateway\dist\gateway\src\mcp\server.js
```

Si ya estaba registrado con otra carpeta, quítalo antes con `claude mcp remove --scope user atalaya`. Comprobación: `/mcp` en Claude Code muestra `atalaya` conectado.

## Guardar los secretos fuera del `.env` (recomendado)

Por defecto los secretos (`INTERNAL_TOKEN`, `GITHUB_TOKEN`, `JIRA_API_TOKEN` y `JIRA_OAUTH_CLIENT_SECRET`) viven en el `.env`, en texto plano: una copia de la carpeta o un respaldo los expone. Hay dos alternativas, que se eligen con `SECRETS_BACKEND` en el `.env`. No cambia qué servicio lee qué secreto: el gateway lee todos y `pr-reviewer`, `INTERNAL_TOKEN` y `GITHUB_TOKEN`.

| `SECRETS_BACKEND` | Dónde viven                                                                                  | Cuándo                                                   |
| ----------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `env` (defecto)   | En el `.env`                                                                                 | Desarrollo y CI                                          |
| `machine`         | Archivo cifrado con DPAPI de equipo en `%ProgramData%\Atalaya\<id>` (lo lee `atalaya-servicios`) | **Instalación permanente**                               |
| `os`              | Administrador de credenciales de tu usuario de Windows                                       | Correr la plataforma con tu usuario (`npm start`, `dev`) |

**Por qué `machine` y no `os` en la instalación permanente.** El Administrador de credenciales es de cada usuario y su cifrado depende de la contraseña de la cuenta. `instalar` y `comprobar` resetean a propósito la contraseña de `atalaya-servicios`, y eso deja ilegible lo guardado (se comprobó en la instalación real: el almacén quedó vacío y el gateway no arrancó). DPAPI de equipo no depende de ninguna contraseña. Quien puede descifrar es cualquier proceso de ese equipo, así que el control de acceso es la carpeta: solo administradores y SYSTEM escriben, y `atalaya-servicios` solo lee. Una copia del `.env`, del clon o de un respaldo no lleva los secretos, y el archivo copiado a otro equipo no se descifra.

Los comandos son los mismos en ambos: `set <NOMBRE>`, `delete <NOMBRE>`, `list` y `migrar`. El valor se pide sin eco: nunca va como argumento, así que no queda en el historial de la terminal. `list` muestra solo nombres. Los nombres válidos son `GITHUB_TOKEN`, `JIRA_API_TOKEN`, `JIRA_OAUTH_CLIENT_SECRET` e `INTERNAL_TOKEN`; cualquier otro se rechaza.

| Comando                     | Almacén                                       | Se corre                           |
| --------------------------- | --------------------------------------------- | ---------------------------------- |
| `npm run secretos:servicio` | `machine` (el de la instalación permanente)   | PowerShell **como administrador**  |
| `npm run secretos`          | `os` (tu usuario)                             | Consola normal                     |

### Activarlo (migrar el `.env`)

Con PowerShell **como administrador**, en el clon, tras actualizar:

```powershell
npm run secretos:servicio -- -Operacion migrar
```

Muestra los nombres que va a mover y pide confirmación. Los guarda cifrados, comprueba que se leen igual, deja esos valores vacíos en el `.env` y pone `SECRETS_BACKEND=machine`. Después reinicia: `npm run servicio:detener` y `npm run servicio:iniciar`.

Comprobación: `npm run servicio:estado` informa `Salud: bien`, el `.env` no tiene valores en esas líneas y `npm run secretos:servicio -- -Operacion list` muestra los nombres. Si un secreto falta en el almacén pero está en el entorno, el servicio lo usa igual y deja una advertencia en `data/logs/` (sin el valor) para que lo migres. Como prueba de que la contraseña ya no importa, corre `npm run servicio:comprobar` y repite `list`: los nombres siguen ahí.

### Cargar, rotar y borrar

```powershell
npm run secretos:servicio -- -Operacion set -Secreto GITHUB_TOKEN     # carga o rota (pide el valor)
npm run secretos:servicio -- -Operacion delete -Secreto JIRA_API_TOKEN
npm run secretos:servicio -- -Operacion list
```

Los servicios leen los secretos una sola vez al arrancar: tras cambiar uno, `npm run servicio:detener` y `npm run servicio:iniciar`. Para rotar un token, genéralo nuevo en GitHub o Atlassian, cárgalo con `set` y revoca el viejo. Cada operación cambia solo ese secreto; no toca la contraseña de la cuenta ni las tareas.

### Qué pasa al mover la instalación

Los secretos **no viajan** con el clon, el `.env` ni los respaldos: es lo que se busca. En el equipo nuevo (o en otra carpeta del mismo equipo, que cuenta como otra instalación) hay que volver a cargarlos con `set`, o pegarlos en el `.env` y correr `migrar`. La carpeta se llama como un hash de la ruta del clon, así que dos instalaciones en el mismo equipo no se pisan. `servicio:desinstalar` no borra `%ProgramData%\Atalaya\<id>`: bórrala a mano si ya no la quieres.

## Conectar Jira con OAuth

Opcional: en lugar del API token, la cuenta de Atlassian se conecta desde la web. Sin esta configuración todo sigue funcionando con el token.

**Registrar la app (una sola vez).** En <https://developer.atlassian.com/console/myapps>:

1. _Create_ → _OAuth 2.0 integration_.
2. En _Permissions_, agrega **Jira API** y estos permisos:
   - Lectura: `read:jira-work` (clásico), `read:board-scope:jira-software`, `read:sprint:jira-software` y `read:project:jira` (granulares).
   - Escritura, solo si vas a habilitarla en algún repositorio: `write:jira-work` y `read:jira-user` (clásicos; el segundo lista a quién asignar), `write:sprint:jira-software` y `write:board-scope:jira-software` (granulares).
3. En _Authorization_ → _OAuth 2.0 (3LO)_, la _Callback URL_ es el valor de `WEB_BASE_URL` seguido de `/api/jira/oauth/callback`. Tiene que coincidir exacto: la instalación permanente y la de desarrollo usan direcciones distintas, así que pueden necesitar una app cada una.
4. En _Settings_, copia el _Client ID_ a `JIRA_OAUTH_CLIENT_ID` del `.env`. El _Secret_ va a `JIRA_OAUTH_CLIENT_SECRET`: en el `.env` o, con `SECRETS_BACKEND=machine`, con `npm run secretos:servicio -- -Operacion set -Secreto JIRA_OAUTH_CLIENT_SECRET` (PowerShell como administrador).

Reinicia el gateway. En la configuración de un repositorio, sección **Jira**, usa **Conectar con Jira**. La conexión es una sola para toda la instalación.

Abre la web desde la misma dirección que `WEB_BASE_URL`: al volver de Atlassian se aterriza ahí.

Los tokens quedan cifrados en `data/jira-oauth.json`, con una clave derivada del client secret. Si rotas el secret o mueves la instalación sin ese archivo, vuelve a conectar. **Desconectar** borra el archivo; el permiso concedido se quita además desde las apps conectadas de tu cuenta de Atlassian.

## Publicarla con Cloudflare

Opcional: abre la instalación en `https://<su-dominio>` con Cloudflare Tunnel y Access ([ADR-004](adr/ADR-004-hosting-y-acceso.md)). No abre puertos y la URL solo responde con el equipo encendido. Se probó en un equipo real, salvo el rechazo de otra cuenta, el acceso desde otra red, el cierre de sesión y el aviso de sesión vencida. Los paneles de Cloudflare y GitHub pueden cambiar de nombres.

**Sigue el orden.** La ruta pública se crea al final: antes tienen que existir la aplicación de Access y la validación del JWT en el gateway.

### a. GitHub como proveedor de identidad

1. En Cloudflare Zero Trust, crea la organización si no existe, elige el plan gratuito (hasta 50 usuarios; pide una tarjeta igual) y anota el dominio del equipo (`<equipo>.cloudflareaccess.com`).
2. En GitHub (_Settings → Developer settings → OAuth Apps_), crea una OAuth App con _Homepage URL_ `https://<equipo>.cloudflareaccess.com` y _Authorization callback URL_ `https://<equipo>.cloudflareaccess.com/cdn-cgi/access/callback`.
3. En Zero Trust, agrega el proveedor GitHub con el _Client ID_ y el _Client Secret_ ([guía oficial](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/github/)). El secreto queda solo en Cloudflare.

Comprobación: la prueba del proveedor en el panel termina bien.

### b. Aplicación de Access

1. Crea una aplicación _Self-hosted_ para `<su-dominio>`, sin ruta, así cubre todo el dominio.
2. Deja GitHub como único método de inicio de sesión (sin _One-time PIN_).
3. Crea una sola política _Allow_ que incluya solo el correo de tu cuenta de GitHub. No agregues políticas _Bypass_ ni _Service Auth_.
4. Elige la duración de la sesión (por ejemplo, 24 horas).
5. Copia la etiqueta _Application Audience (AUD)_.

### c. Gateway

En el `.env` del clon instalado:

```
ACCESS_TEAM_DOMAIN=<equipo>.cloudflareaccess.com
ACCESS_AUD=<etiqueta AUD>
PUBLIC_HOSTNAME=<su-dominio>
```

Cambia además `WEB_BASE_URL` a `https://<su-dominio>`. Reinicia con `npm run servicio:detener` y `npm run servicio:iniciar`. Con una sola de las tres variables (`ACCESS_TEAM_DOMAIN`, `ACCESS_AUD` y `PUBLIC_HOSTNAME`), el gateway no arranca y dice cuál falta.

Comprobación: `npm run servicio:estado` informa `Salud: bien` y este pedido, que imita al túnel, responde `401`:

```powershell
curl.exe -i -H "Host: <su-dominio>" http://127.0.0.1:3001/api/health
```

### d. `cloudflared` como servicio sin privilegios

1. En Zero Trust, crea un túnel de tipo _Cloudflared_. **No corras el comando de instalación que muestra el panel**: dejaría el token en la configuración del servicio. Copia solo el token (el texto largo que sigue a `--token` o `install`). Todavía no agregues la ruta pública.
2. Instala `cloudflared` 2025.6.1 o superior: `winget install --id Cloudflare.cloudflared`.
3. En una consola de PowerShell **nueva y como administrador**:

```powershell
$exe = (Get-Command cloudflared).Source
$dir = "$env:ProgramData\cloudflared"
$token = "$dir\token"
New-Service -Name cloudflared -StartupType Automatic -BinaryPathName "`"$exe`" tunnel --no-autoupdate run --token-file `"$token`""
sc.exe config cloudflared obj= "NT SERVICE\cloudflared"
sc.exe failure cloudflared reset= 86400 actions= restart/10000/restart/60000/restart/60000
New-Item -ItemType Directory -Force $dir
icacls $dir /inheritance:r /grant:r "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)F" "NT SERVICE\cloudflared:(OI)(CI)R"
notepad $token
```

4. Pega el token en el archivo, guárdalo, cierra el Bloc de notas y corre `Start-Service cloudflared`.

Comprobaciones:

- `$exe` empieza con `C:\Program Files`.
- `(Get-CimInstance Win32_Service -Filter "Name='cloudflared'").StartName` dice `NT SERVICE\cloudflared`.
- `icacls $token` solo nombra a `SYSTEM`, `Administradores` y `NT SERVICE\cloudflared`.
- El panel muestra el túnel como _Healthy_.

### e. Ruta pública

En el túnel, agrega la ruta pública `<su-dominio>` con el servicio `HTTP` `127.0.0.1:3001`, sin cambiar el encabezado `Host`. Cloudflare crea el registro DNS.

### f. Comprobaciones finales

1. `curl.exe -sI https://<su-dominio>` responde una redirección a `<equipo>.cloudflareaccess.com`.
2. En otra red, el dominio pide iniciar sesión con GitHub, abre la web y muestra **Cerrar sesión**.
3. Con otra cuenta de GitHub, Access niega el acceso.
4. En el equipo, `Get-NetTCPConnection -State Listen -LocalPort 3001,3101` muestra solo `127.0.0.1`.
5. `http://127.0.0.1:3001` sigue funcionando sin iniciar sesión.

### MCP desde otra computadora

Opcional, después de publicar. Claude Code en otro equipo usa el MCP en `https://<su-dominio>/mcp` entrando con GitHub. El login se probó desde el equipo que aloja Atalaya; **falta probarlo de punta a punta desde otro equipo**.

1. En Zero Trust, crea **otra** aplicación _Self-hosted_ para `<su-dominio>` con la ruta `mcp`. No cambies la aplicación de la web.
2. Deja GitHub como único método y una sola política _Allow_ con tu correo. Sin _Bypass_ ni _Service Auth_.
3. En _Advanced settings_, activa **Managed OAuth** y permite clientes en _localhost_ y _loopback_. Elige un token de acceso corto (15 minutos) y una sesión de 7 días.
4. Copia su etiqueta AUD en el `.env` del clon instalado y reinicia (`npm run servicio:detener` y `npm run servicio:iniciar`):

```
ACCESS_MCP_AUD=<etiqueta AUD de la aplicación /mcp>
ACCESS_ALLOWED_EMAIL=<el correo que admiten tus políticas de Access>
```

`ACCESS_ALLOWED_EMAIL` hace falta para **todo** el acceso por el dominio, también la web: ponlo antes de actualizar la instalación o el dominio responderá `403` hasta que esté.

5. En el otro equipo:

```powershell
claude mcp add --scope user --transport http atalaya https://<su-dominio>/mcp
claude
```

   Dentro de Claude Code: `/mcp` → `atalaya` → **Authenticate**. `claude mcp login atalaya` falló en las pruebas (`JSON Parse error: Unrecognized token '<'`, con la versión 2.1.334): la dirección estándar de descubrimiento queda fuera de `/mcp` y devuelve el login de la web.

Comprobaciones:

- `curl.exe -i -X POST https://<su-dominio>/mcp` responde `401` con la cabecera `WWW-Authenticate`.
- `curl.exe -i -X POST -H "Host: <su-dominio>" http://127.0.0.1:3001/mcp` responde `401`.
- `/mcp` en Claude Code del otro equipo muestra `atalaya` conectado. Anota la versión (`claude --version`).
- La web en el dominio sigue pidiendo sesión y funcionando, y no aparece ningún aviso de alerta.

#### Alertas de acceso

El gateway muestra un aviso en la web y en `npm run servicio:estado` hasta que lo descartes desde la web:

| Alerta | Qué hacer |
| --- | --- |
| Un pase del MCP llegó sin la marca `oauth` | La web podría estar aceptando pases de Claude Code: desactiva Managed OAuth en la aplicación `/mcp`, revoca las sesiones y revísalo |
| Intentó entrar una cuenta no autorizada | Cloudflare la dejó pasar: revisa las políticas de las aplicaciones y sus registros |

No avisan por correo. No detectan a quien Cloudflare rechaza (está en _Zero Trust → Logs → Access_), ni a quien use tu sesión o un token tuyo. La de `oauth` salta cuando algo usa `/mcp`: un pase robado y usado solo contra la web, sin la marca, no se detectaría.

**Revocar:** en el otro equipo, `claude mcp logout atalaya`; en Cloudflare, revoca las sesiones del usuario. Para cerrar el MCP remoto, borra la aplicación `/mcp` y vacía `ACCESS_MCP_AUD`.

### Mantener y dejar de publicar

- **Actualizar `cloudflared`:** no lo hace solo. Cada tanto, como administrador: `winget upgrade --id Cloudflare.cloudflared` y `Restart-Service cloudflared`.
- **Cambiar el token:** genera uno nuevo en el panel, reemplaza el contenido del archivo y reinicia el servicio.
- **Dejar de publicar:** quita la ruta pública en el panel; después `Stop-Service cloudflared` y `sc.exe delete cloudflared`, borra `$env:ProgramData\cloudflared` y vacía las dos variables del `.env`.
- **Mover a otro equipo:** repite los pasos d y f allí y detén el servicio en el equipo viejo. El `.env` ya lleva las variables.

## Uso diario

Los comandos se corren en el clon instalado.

| Comando                        | Qué hace                                                      |
| ------------------------------ | ------------------------------------------------------------- |
| `npm run servicio:estado`      | Último respaldo, procesos, reinicios y salud                  |
| `npm run respaldo:restaurar`   | Lista las copias de la base y [restaura una](#restaurar)      |
| `npm run servicio:detener`     | Detiene los servicios hasta `iniciar`, también tras reiniciar |
| `npm run servicio:iniciar`     | Los vuelve a arrancar                                         |
| `npm run actualizar`           | Actualiza ahora, a mano, y muestra el resultado               |
| `npm run servicio:comprobar`   | Comprueba los permisos de las cuentas (como administrador)    |
| `npm run servicio:tareas`      | Estado de las tareas programadas                              |
| `npm run servicio:desinstalar` | Quita tareas y cuentas (como administrador); no borra datos   |
| `npm run prod`                 | Sin tareas instaladas: compila y arranca en la consola        |

**Desarrollar en la misma computadora.** La instalación y `npm run dev` usan los mismos puertos: corre `npm run servicio:detener` en el clon instalado antes de desarrollar y `npm run servicio:iniciar` al terminar.

## Actualizaciones

La actualización es **manual**: ninguna tarea la lanza, ni al encender el equipo ni a una hora. Cuando quieras una versión nueva, en una consola **normal** (no de administrador), dentro del clon:

```powershell
npm run actualizar
```

No hace falta detener el servicio antes ni iniciarlo después: el comando lo pausa y lo vuelve a levantar. La **Versión instalada** de la web (Configuración → Status Checks) muestra si hay commits de `main` por instalar; no actualiza, solo avisa.

1. No toca nada si el clon tiene cambios locales, está en otra rama o tiene commits que no están en `origin/main`.
2. Si `main` es la versión instalada, no reinicia. Compara con lo instalado, así que un `git pull` hecho a mano también se aplica con `npm run actualizar`.
3. Detiene el servicio, respalda la base, avanza `main`, instala, compila, arranca y espera hasta tres minutos a que todo responda.
4. Si algo falla, vuelve a la versión anterior y, si la nueva llegó a arrancar, le pide al servicio que restaure la base. Si el servicio no está para hacerlo, la vuelta atrás queda pendiente hasta el próximo `npm run actualizar`. Volver a correrlo reintenta el commit que falló.

Si se corta a medias (por ejemplo, por un corte de luz), el servicio no arranca hasta que corras `npm run actualizar`: lo primero que hace es deshacer lo que quedó a medias. `npm run servicio:estado` lo avisa.

El resultado queda en `operacion/actualizador/actualizacion.log`. Comprobación: la última línea `Resultado:` dice `actualizada` o `sin-cambios`.

**Si dice `No se pudo volver atrás`:** los servicios quedan detenidos. Revisa en el log qué comando falló (suele ser la red), corrígelo y corre `npm run actualizar`, que primero completa la vuelta atrás.

### Quitar la actualización automática de una instalación anterior (FIX-09)

Las instalaciones hechas antes de FIX-09 tienen la tarea «Actualizacion» y la cuenta `atalaya-update`. El orden:

1. En una consola normal, en el clon: `npm run actualizar`. La tarea vieja atiende el pedido y trae el código nuevo. Si responde «La tarea de actualización no está revisando pedidos» (por ejemplo, por el ahorro de energía), usa `npm run actualizar:local`: el código viejo todavía lo tiene y actualiza en la consola. Hasta el paso 2, la tarea vieja sigue registrada pero no hace nada.
2. En una consola de PowerShell **como administrador**, en el clon, **una sola vez**: `npm run servicio:instalar`. Quita la tarea «Actualizacion» y la cuenta `atalaya-update`, vuelve a dejar los permisos y registra de nuevo la tarea Servicio, que se reinicia.
3. Comprobación: `npm run servicio:tareas` muestra solo la tarea Servicio y `npm run servicio:estado` informa `Salud: bien`.

## Respaldos de la base

Con la plataforma en uso, el servicio copia la base **una vez cada 24 horas** (y al arrancar, si ya tocaba) con la API de backup de SQLite. Cada copia es un solo archivo, `atalaya-<fecha en UTC>.db`, que solo queda si pasa `integrity_check`.

- **Dónde:** en `BACKUP_DIR`; vacía, en `<clon>-respaldos`.
- **Cuánto duran:** después de cada copia correcta se borran las de más de 14 días y nunca quedan más de 14. La más reciente no se borra: si el equipo estuvo apagado semanas, sigue quedando una.
- **Si falla:** queda `ATENCIÓN` en `data/logs/servicio.log`, se reintenta cada hora y no se borra ninguna copia. `npm run servicio:estado` avisa si falta la copia o está atrasada.
- **El `.env` no se copia,** porque tiene los tokens. Guárdalo aparte, en un gestor de contraseñas o un medio cifrado: sin él hay que generar tokens nuevos.
- **Los secretos que guardaste con `SECRETS_BACKEND=machine` u `os` tampoco se copian** (ver «Guardar los secretos fuera del `.env`»). Guarda los tres valores en un gestor de contraseñas: al restaurar en otro equipo se vuelven a cargar con `secretos:servicio`.

### Activarlo en una instalación ya hecha

Cuando la actualización traiga esta versión, el servicio todavía no puede crear la carpeta. En una consola de PowerShell **como administrador**, dentro del clon:

```powershell
npm run servicio:instalar
```

Comprobación: las líneas sobre la carpeta de respaldos empiezan con `bien` y, un minuto después, `npm run servicio:estado` muestra `Último respaldo`.

### Copia fuera del equipo con Google Drive

Una copia en el mismo disco no sirve si el disco falla. [Google Drive para escritorio](https://support.google.com/drive/answer/13470231) puede sincronizar la carpeta de respaldos; Atalaya no necesita credenciales de Google. Los nombres de los menús pueden cambiar.

1. Instala Google Drive para escritorio e inicia sesión con tu cuenta.
2. En sus preferencias, agrega una carpeta de tu equipo, elige la carpeta de respaldos y la opción de **sincronizar con Google Drive** (no la de Google Fotos).
3. Comprobación: en [drive.google.com](https://drive.google.com), en **Computadoras**, aparece la copia del día.
4. Comprueba el borrado: crea `prueba.txt` en la carpeta, espera a verlo en Drive, bórralo y confirma que pasa a la papelera de Drive.

Ten en cuenta:

- Drive solo sube y borra **con tu sesión de Windows abierta**. La copia local se hace igual.
- Un archivo borrado queda en la papelera de Drive, que Google vacía a los 30 días: una copia puede existir allí hasta unos 44 días. Para que sea menos, vacía la papelera a mano.
- Las copias **suben sin cifrar** y pueden incluir datos de repositorios privados. Activa la verificación en dos pasos, no compartas la carpeta y revisa qué aplicaciones tienen acceso a tu Drive.
- Otro destino, como un disco externo, se configura con `BACKUP_DIR` y reinstalando las tareas. Una carpeta de red no sirve: las cuentas de Atalaya no tienen acceso.

### Restaurar

En el clon instalado, desde una consola normal:

```powershell
npm run respaldo:restaurar
```

lista las copias. Para volver a una:

```powershell
npm run respaldo:restaurar -- atalaya-<fecha>.db
```

Muestra la fecha de la copia y pide escribir `restaurar`. Tu usuario solo deja el pedido: el servicio valida la copia, detiene la plataforma, guarda la base actual como `atalaya-<fecha>-antes-de-restaurar.db` (con la misma retención), pone la copia y arranca. Si la plataforma no responde bien en tres minutos, vuelve a la base anterior. No corre durante una actualización. Si la base actual está dañada y no se puede copiar, sus archivos quedan en `data/base-descartada/` (solo los de la última vez).

Comprobación: termina con `Restauración (hecha)` y la web muestra los datos de esa fecha. Para deshacerla, restaura la copia `antes-de-restaurar`.

### Probar una copia sin tocar la instalación

```powershell
npm run respaldo:restaurar -- atalaya-<fecha>.db --destino C:\atalaya-prueba
```

Deja la copia como `C:\atalaya-prueba\atalaya.db`; no pisa una base existente. `<copia>` también puede ser la ruta de un archivo bajado de Drive. Para arrancar con esos datos, en un clon de desarrollo pon `DB_PATH=C:\atalaya-prueba\atalaya.db` en su `.env` y corre `npm run dev` (con el servicio instalado detenido). Comprobación: la web muestra los mismos repositorios. Borra la carpeta al terminar.

`npm run smoke` repite este recorrido con datos de prueba.

### Si se perdió el equipo

1. Baja de Drive la copia más reciente.
2. En el equipo nuevo, sigue los pasos 1 a 5 de esta guía con tu `.env`.
3. Copia el archivo bajado a la carpeta de respaldos, con su mismo nombre, y corre `npm run respaldo:restaurar -- <copia>`.

## Logs y respaldos de las actualizaciones

Quedan en `data/` y `operacion/`, que Git ignora.

| Archivo                            | Contenido                           |
| ---------------------------------- | ----------------------------------- |
| `data/logs/servicio.log`           | Arranques, caídas y pausas          |
| `data/logs/gateway.log`            | Salida del gateway                  |
| `data/logs/pr-reviewer.log`        | Salida del revisor                  |
| `operacion/actualizador/actualizacion.log`      | Cada actualización y su resultado   |
| `operacion/actualizador/respaldos/<fecha>-<commit>/` | La base antes de cada actualización |

Cada log rota al llegar a 5 MB y se conservan 5 anteriores (`.1` a `.5`). De la base se conservan los últimos 5 respaldos. La base y sus respaldos pueden contener datos de repositorios privados sin cifrar: trátalos como el `.env`.

## Mover la instalación a otro equipo

Solo hay que llevar el `.env` y la base. Si guardas los secretos fuera del `.env`, no viajan: hay que volver a cargarlos en el equipo nuevo (ver «Guardar los secretos fuera del `.env`»).

1. En el equipo viejo: `npm run servicio:detener` y, como administrador, `npm run servicio:desinstalar`.
2. Copia `.env` y los archivos `data/atalaya.db*` (si usas otro `DB_PATH`, los de esa ruta) a un medio cifrado o por la red local.
3. En el equipo nuevo, sigue los pasos 1 y 2 de esta guía. Pon el `.env` en la raíz del clon y la base en `data/`.
4. Sigue desde el paso 4.
5. Comprobación: la web muestra los mismos repositorios y `npm run servicio:estado` informa `Salud: bien`.
6. Borra la copia intermedia y, cuando todo funcione, el `.env`, `data/` y la carpeta de respaldos del equipo viejo. En el nuevo, vuelve a configurar Google Drive.

## Pasar de una instalación anterior

Las instalaciones hechas antes de separar las cuentas corren **como administrador** con tu usuario. No las actualices con sus propias tareas.

1. **Antes de fusionar la corrección en `main`,** en el clon viejo y como administrador: `npm run servicio:desinstalar`.
2. Cumple los requisitos del paso 1 (Node para todos los usuarios) y haz el paso 2 en la carpeta nueva.
3. Copia el `.env` y los archivos `data\atalaya.db*` del clon viejo al nuevo.
4. Sigue desde el paso 4 y registra de nuevo el MCP (paso 7).
5. Cuando todo funcione, borra el clon viejo.
