# Instala, consulta o quita las tareas programadas de Atalaya en Windows.
#   Servicio:      al encender (y cada minuto, por si se cayo), sin iniciar sesion.
#   Actualizacion: todos los dias a las 4:00, o apenas el equipo este disponible.
# Instalar y desinstalar requieren una consola de PowerShell "como administrador".
# Los nombres incluyen la carpeta del clon, para que dos instalaciones no se pisen.
# Sin tildes a proposito: Windows PowerShell 5.1 lee este archivo como ANSI.
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('instalar', 'estado', 'desinstalar')]
    [string]$Accion,
    [string]$Hora = '04:00'
)

$ErrorActionPreference = 'Stop'

$raiz = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$sufijo = Split-Path $raiz -Leaf
$carpeta = '\Atalaya\'
$tareaServicio = "Servicio ($sufijo)"
$tareaActualizacion = "Actualizacion ($sufijo)"
$nombres = @($tareaServicio, $tareaActualizacion)

function Test-Administrador {
    $usuario = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($usuario)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Get-TareaAtalaya([string]$nombre) {
    Get-ScheduledTask -TaskPath $carpeta -TaskName $nombre -ErrorAction SilentlyContinue
}

if ($Accion -eq 'estado') {
    foreach ($nombre in $nombres) {
        $tarea = Get-TareaAtalaya $nombre
        if (-not $tarea) {
            Write-Output "${nombre}: no instalada"
            continue
        }
        $info = $tarea | Get-ScheduledTaskInfo
        Write-Output "${nombre}: $($tarea.State)"
        Write-Output "  Ultima ejecucion:  $($info.LastRunTime) (resultado $($info.LastTaskResult))"
        Write-Output "  Proxima ejecucion: $($info.NextRunTime)"
    }
    exit 0
}

if (-not (Test-Administrador)) {
    Write-Error 'Abre PowerShell como administrador y vuelve a correr el comando.'
}

if ($Accion -eq 'desinstalar') {
    foreach ($nombre in $nombres) {
        if (Get-TareaAtalaya $nombre) {
            Stop-ScheduledTask -TaskPath $carpeta -TaskName $nombre
            Unregister-ScheduledTask -TaskPath $carpeta -TaskName $nombre -Confirm:$false
            Write-Output "Quitada: $nombre"
        }
    }
    exit 0
}

$node = (Get-Command node).Source
$usuario = [Security.Principal.WindowsIdentity]::GetCurrent().Name
# S4U: corre con tu usuario aunque no hayas iniciado sesion, sin guardar la contrasena.
$principal = New-ScheduledTaskPrincipal -UserId $usuario -LogonType S4U -RunLevel Limited

# Por defecto una tarea corre con prioridad baja (7), tambien de disco: la compilacion tardaba
# minutos con el servicio detenido. 4 es la prioridad normal.
$prioridad = 4

function New-AccionNode([string]$argumentos) {
    New-ScheduledTaskAction -Execute $node -Argument $argumentos -WorkingDirectory $raiz
}

$ajustesServicio = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
    -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -Priority $prioridad
$disparadores = @(
    (New-ScheduledTaskTrigger -AtStartup),
    # Si el proceso ya corre, no hace nada; si se cayo, lo vuelve a lanzar.
    (New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 1))
)
Register-ScheduledTask -Force -TaskPath $carpeta -TaskName $tareaServicio `
    -Description "Atalaya: gateway, servicios y web ($raiz)" `
    -Action (New-AccionNode 'scripts\produccion\servicio.ts --tarea') `
    -Trigger $disparadores -Settings $ajustesServicio -Principal $principal | Out-Null

$ajustesActualizacion = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
    -ExecutionTimeLimit (New-TimeSpan -Hours 1) -MultipleInstances IgnoreNew -Priority $prioridad
Register-ScheduledTask -Force -TaskPath $carpeta -TaskName $tareaActualizacion `
    -Description "Atalaya: actualiza desde main ($raiz)" `
    -Action (New-AccionNode 'scripts\produccion\actualizar.ts --auto') `
    -Trigger (New-ScheduledTaskTrigger -Daily -At $Hora) `
    -Settings $ajustesActualizacion -Principal $principal | Out-Null

Start-ScheduledTask -TaskPath $carpeta -TaskName $tareaServicio
Write-Output "Instaladas en el Programador de tareas, carpeta ${carpeta}:"
Write-Output "  $tareaServicio"
Write-Output "  $tareaActualizacion (a las $Hora)"
