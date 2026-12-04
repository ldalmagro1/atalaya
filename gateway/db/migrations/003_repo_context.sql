-- El contexto pasa de la sección del revisor a la configuración del repositorio (ATAL-19).
-- Se conserva el texto guardado; sin él, queda la plantilla con la que nace un repositorio.
UPDATE gateway_repos
SET config_json = json_remove(
  json_set(
    config_json,
    '$.context',
    coalesce(
      json_extract(config_json, '$.tools.pr_reviewer.settings.contextMd'),
      '# Contexto del repositorio

## Arquitectura
(Describe capas, módulos principales y cómo se relacionan.)

## Convenciones
(Nombres, estructura de carpetas, manejo de errores, estilo de tests, lo que el equipo exige.)

## Decisiones de diseño
(Decisiones tomadas y su motivo. Qué NO hay que cambiar sin discutirlo.)

## Reglas de dominio
(Invariantes del negocio que el código debe respetar siempre.)

## Zonas frágiles
(Partes del código que se rompen fácil, tienen deuda técnica o requieren cuidado extra.)
'
    )
  ),
  '$.tools.pr_reviewer.settings.contextMd'
)
-- `CASE` porque las funciones JSON fallan con un texto que no lo es; esas filas se dejan igual.
WHERE CASE
  WHEN json_valid(config_json)
    THEN json_type(config_json, '$.context') IS NULL
  ELSE 0
END;
