# ADR-004 · Hosting local con Cloudflare Tunnel y Access, con escalones de escalado

Nov 23, 2026 · @Lucas · v0.2

*Estado:* Aceptada. *Depende de:* ADR-001, ADR-002 y ADR-003. *Origen:* ATAL-26 (discovery de hosting).

## Contexto

Se quiere abrir Atalaya desde cualquier computadora con `atalaya.lucasdalmagro.com` (dominio con DNS en Cloudflare), sin gastar en hosting. (*ATAL-30:* el subdominio previsto era `atalaya-dev`.) ADR-003 exige un solo host o volumen con SQLite (WAL). La meta de largo plazo es multiusuario (login con GitHub, cada persona ve sus repos), pero se arranca con un solo usuario.

Se evaluaron: solo local, local con Tunnel y Access, host con disco (VPS o contenedor), frontend en Cloudflare con base gestionada, AWS y Vercel. Quedaron descartadas por costo o por no ofrecer disco persistente: Render, Koyeb, Fly.io, Railway, AWS (el free tier de cuentas nuevas vence), Cloudflare Workers/Pages/D1 y Vercel (funciones con sistema de archivos efímero, incompatibles con SQLite). El informe completo con fuentes y fecha está en el comentario de ATAL-26.

## Alternativas

| Alternativa | Costo | Disco persistente | Contradice ADR-003 |
|---|---|---|---|
| **A. Equipo propio con Tunnel y Access** | **$0** | **Sí** | **No** |
| **B. Otra computadora de casa, igual que A** | **$0** | **Sí** | **No** |
| **C. Google Cloud e2-micro (Always Free) con Tunnel y Access** | **$0 dentro del límite** | **Sí** | **No** |
| D. Frontend en Cloudflare y API con base gestionada | Variable | Sí | Sí |
| E. AWS, Fly.io, Railway, Render, Koyeb o Vercel | Pago o sin disco | Variable | Variable |

## Decisión

Se adoptan A, B y C como **escalones**, en ese orden:

1. **Escalón A (inicial):** Atalaya corre en la computadora de Lucas, encendida mientras se trabaja o se usa. `cloudflared` publica `atalaya.lucasdalmagro.com` sin abrir puertos. Cloudflare Access pide login de GitHub y deja pasar solo al usuario de Lucas.
2. **Escalón B:** si la máquina actual se resiente, se pasa a otra computadora de la casa, con la misma instalación (túnel, `.env` y archivo de base movidos).
3. **Escalón C:** si no hay otra máquina disponible, Google Cloud e2-micro. Exige tarjeta de crédito, alertas de presupuesto desde el primer día, región de EE. UU. y disco estándar, y respeta el límite de salida de 1 GB al mes.
4. **Idea a muy largo plazo, sin compromiso:** una Raspberry Pi dedicada como host. No está en los planes de compra. Si algún día se evalúa, hay que verificar antes que `better-sqlite3` instale en ARM y medir si alcanza; no se verificó.
5. **Multiusuario:** fase posterior, fuera de esta decisión. Requiere login propio con GitHub App, tokens por usuario cifrados, datos y autorización por usuario y MCP remoto con identidad por usuario. Cambiaría la regla de tokens solo en `.env` y la de «un solo usuario» de ADR-003. Se encara con historias propias.

Reglas del escalón A:

- El gateway y los servicios siguen escuchando solo en `127.0.0.1`. Tunnel se conecta desde el mismo equipo.
- El gateway valida el JWT de la cabecera `Cf-Access-Jwt-Assertion` (firma con las claves de `<equipo>.cloudflareaccess.com/cdn-cgi/access/certs`, `iss`, `aud`, `exp`) y rechaza lo que no lo traiga. Su CORS suma `https://atalaya.lucasdalmagro.com`.
- (*ATAL-30*) El JWT se exige a los pedidos que llegan por el túnel: los que traen el `Host` público o alguna cabecera `Cf-*`. Los clientes locales (web en `127.0.0.1`, MCP, servicios y comprobaciones de salud) siguen sin él. Por el dominio no se ofrecen `/internal/*` ni `/api/mcp/*`, y un `POST`, `PUT` o `DELETE` con otro `Origin` se rechaza. Sin `ACCESS_TEAM_DOMAIN` y `ACCESS_AUD` en el `.env`, el gateway rechaza todo pedido del túnel.
- (*ATAL-30*) `cloudflared` corre como servicio con la cuenta virtual `NT SERVICE\cloudflared`, que no es administradora, con el token en un archivo que solo ella, SYSTEM y los administradores leen. No se actualiza solo.
- No se publica nada hasta que existan Tunnel, Access y la validación del JWT.
- (*ATAL-33*) El MCP local sigue por stdio. Para otra computadora, el gateway lo expone por HTTP en `/mcp`, detrás de una aplicación de Access propia de esa ruta con Managed OAuth (login de GitHub). `/mcp` exige siempre el JWT de esa aplicación (`ACCESS_MCP_AUD`), que no sirve para el resto del gateway. `/api/mcp/*` sigue sin ofrecerse por el dominio. Se descartaron el token de servicio y el Bypass con token propio. La audiencia no separa los pases (Cloudflare puede incluir las de las dos aplicaciones en ambos): los separa la marca `oauth` del JWT, que solo `/mcp` admite y la web rechaza. Además, todo pedido público exige el correo `ACCESS_ALLOWED_EMAIL`, y el gateway guarda una alerta si llega otro correo o un `POST /mcp` sin la marca.
- (*Reemplazado por FIX-09: la actualización es manual, con `npm run actualizar`; ya no hay tarea ni cuenta de actualización. Se conserva el texto como historia.*) La instalación local se actualiza sola desde `main` (*actualizado por ATAL-31*, que reemplaza «sin CD, despliegue manual»): corre desde un clon propio que una vez al día, a las 4:00, trae `main`, compila y reinicia; si falla, vuelve a la versión y la base anteriores. Es el equipo el que consulta a GitHub: no se expone ni se instala un runner. Desplegar fuera de la máquina local sigue fuera de alcance (SE-006). `atalaya` es el único ambiente. Ver la [guía de instalación](../guia-instalacion.md).
- Ningún proceso de la instalación corre como administrador (*ATAL-31, corrección; la cuenta de actualización y el pedido por archivo quedaron sin efecto con FIX-09: ahora actualiza el usuario, con sus permisos, a mano*). Los servicios usan una cuenta local que no puede escribir el código; la actualización, otra que sí. El usuario pide actualizar dejando un archivo y no ejecuta nada con permisos sobre la instalación. No hay canal que escuche órdenes: se coordinan con archivos en carpetas con permisos distintos. El clon va fuera de los perfiles de usuario y Node instalado para todo el equipo.

- (*ATAL-32*) El servicio copia la base una vez por día, con la plataforma en uso, a una carpeta fuera del clon y conserva dos semanas. La copia fuera del equipo la hace Google Drive para escritorio sobre esa carpeta, sin credenciales en Atalaya y sin cifrado propio. Se descartaron Litestream y Cloudflare R2. Restaurar sobre la instalación lo hace el propio servicio a pedido.

## Consecuencias

- (+) Costo cero y sin cambios en ADR-003 ni en el stack.
- (+) El dominio se usa desde el primer día, y el nombre se conserva al pasar de un escalón a otro.
- (−) La URL solo responde mientras el equipo esté encendido.
- (−) (*Con FIX-09 la actualización es manual, pero lo que llegue a `main` se ejecuta igual al actualizar.*) Con la actualización automática, todo lo que llegue a `main` se ejecuta en el equipo con acceso a sus tokens y, al usar el MCP o los comandos del clon, con el usuario de la persona. Depende de la protección de `main` y de la cuenta de GitHub. La separación de cuentas no cubre este riesgo.
- (−) Un servicio comprometido ya no puede modificar el código ni obtener más permisos por esa vía, pero sigue leyendo el `.env` y la base, escribe en la base, tiene salida a la red y lee lo que cualquier cuenta local pueda leer fuera del perfil del usuario.
- (−) La instalación necesita dos cuentas locales y permisos propios; moverla o instalarla exige más pasos.
- (−) Desde Argentina, la nube en EE. UU. (escalón C) suma latencia; no se midió.
- (−) Access exige un método de pago aunque el plan sea gratuito (según foros de la comunidad; no se pudo confirmar en documentación oficial).
- (−) Cada persona sigue siendo un posible punto de falla: el equipo guarda el `.env` y la base, que hay que cifrar y respaldar. (*ATAL-32:* la base se respalda; el `.env` se guarda a mano y las copias suben a Drive sin cifrar.)

## Verificaciones pendientes

Se resuelven con una prueba de concepto sin costo, que es la primera historia propuesta:

- Que Cloudflare Tunnel sea gratuito sin límites ocultos y los límites reales de Access.
- Consumo real de RAM, CPU y latencia desde Argentina con el gateway y `pr-reviewer` reales.
- El MCP remoto de punta a punta desde otro equipo (el login ya funcionó desde `/mcp` en Claude Code), y si Access acepta el token de `/mcp` en las rutas de la web.
- Para el escalón C: RAM de la e2-micro (1 GB, 25% de CPU sostenida), si el tráfico por Tunnel cuenta contra el 1 GB de salida gratuita, y si hace falta cuenta de facturación y cómo cuenta la IP externa.
- Para la fase multiusuario: límites de la API de GitHub con tokens de usuario de GitHub App, y que Litestream funcione con `better-sqlite3`.
