# Registro de fixes

Cambios que se hacen fuera de una historia de Jira. Cada uno tiene su rama `fix-NN-descripcion`, commits `FIX-NN: mensaje` y su PR a `main`.

## FIX-01: estado de producción y orden de la configuración

**Fecha:** 2026-12-02 · **Rama:** `fix-01-configuracion-y-status-checks`

### Síntoma

Tras fusionar los PR #33 y #32, la instalación permanente seguía en la versión anterior y no había forma de verlo desde la web.

### Causa

- El equipo estaba suspendido a las 4:00. La tarea no lo despierta: se pone al día cuando vuelve.
- Al volver, con el ahorro de energía activo, Windows demora las tareas que no corren con el usuario con sesión iniciada ([documentación de `ITaskSettings`](https://learn.microsoft.com/en-us/windows/win32/api/taskschd/nn-taskschd-itasksettings)), como las de Atalaya.

### Qué se decidió sobre el ahorro de energía

No se cambia nada. Al encender el equipo se lo deja unos minutos sin ahorro de energía para que la actualización corra.

### Cambios

- **Configuración dividida en secciones:** «Conexiones» (Claude Code) y «Status Checks» (estado de la plataforma y versión instalada), con opciones más chicas y el mismo estilo de botón.
- **Una pantalla por opción,** con flecha para volver a Configuración. Los dos chequeos tienen además un botón para repetirlos.
- **Estado de la plataforma detallado:** gateway, cada herramienta, base y repositorios, GitHub, Jira y Claude (MCP).
- **Versión instalada (nuevo):** compara lo instalado con `main` y muestra los commits pendientes, la última revisión del actualizador, la última corrida diaria y el último resultado. Usa `GET /api/system/version`, de solo lectura.
- **Guía de Claude:** el código dentro del texto toma el tamaño del texto, y los títulos son más chicos. El comando se ve completo, sin barra de desplazamiento, con **Copiar** a su derecha.
- **Convenciones del CI:** acepta ramas, títulos y commits de fixes.

### Verificación

Pantallas revisadas en local por Lucas. Tests nuevos para los dos chequeos, la configuración y `GET /api/system/version`; formato, typecheck, lint, tests y build en verde.
