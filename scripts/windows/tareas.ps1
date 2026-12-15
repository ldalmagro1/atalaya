# Instala, comprueba, consulta o quita las tareas programadas de Atalaya en Windows.
#   Servicio:      al encender (y cada minuto, por si se cayo), con la cuenta atalaya-servicios,
#                  que no puede escribir el codigo.
#   La actualizacion es manual (npm run actualizar, con tu usuario): no hay tarea ni cuenta para
#   ella. "instalar" y "desinstalar" quitan la tarea Actualizacion y la cuenta atalaya-update de
#   una instalacion anterior.
#   Secretos:      "secretos" carga, borra, lista o migra los secretos en el almacen de equipo que
#                  lee la cuenta atalaya-servicios (npm run secretos:servicio -- -Operacion set ...).
# La cuenta no es administradora ni puede iniciar sesion. Su contrasena es aleatoria, nueva en cada
# instalacion o comprobacion, y solo la guarda el Programador de tareas.
# Todo menos "estado" requiere una consola de PowerShell "como administrador".
# Los nombres de las tareas incluyen la carpeta del clon, para que dos instalaciones no se pisen.
# Sin tildes a proposito: Windows PowerShell 5.1 lee este archivo como ANSI.
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('instalar', 'comprobar', 'estado', 'desinstalar', 'secretos')]
    [string]$Accion,
    # Solo para "secretos".
    [ValidateSet('set', 'delete', 'list', 'migrar')]
    [string]$Operacion,
    [ValidateSet('GITHUB_TOKEN', 'JIRA_API_TOKEN', 'INTERNAL_TOKEN', 'JIRA_OAUTH_CLIENT_SECRET')]
    [string]$Secreto
)

$ErrorActionPreference = 'Stop'

$raiz = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$sufijo = Split-Path $raiz -Leaf
$carpeta = '\Atalaya\'
$tareaServicio = "Servicio ($sufijo)"
$nombres = @($tareaServicio)
# De instalaciones anteriores a FIX-09: la actualizacion dejo de ser una tarea.
$tareaActualizacion = "Actualizacion ($sufijo)"
$cuentaServicios = 'atalaya-servicios'
$cuentaActualizacion = 'atalaya-update'
# Cuentas que se buscan al quitar procesos y tareas: la de actualizacion ya no se crea.
$cuentas = @($cuentaServicios, $cuentaActualizacion)
$ocultas = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon\SpecialAccounts\UserList'
# Pueden correr tareas; no pueden iniciar sesion en pantalla, por escritorio remoto ni por la red.
$derechos = @(
    'SeBatchLogonRight', 'SeDenyInteractiveLogonRight',
    'SeDenyRemoteInteractiveLogonRight', 'SeDenyNetworkLogonRight'
)
# Con este archivo, que las cuentas no pueden borrar, data/ nunca queda vacia y no se puede
# convertir en un enlace (un junction exige una carpeta vacia).
$ancla = Join-Path $raiz 'data\ancla.txt'
# La carpeta \Atalaya\ del Programador hereda de la raiz que cualquier cuenta crea tareas: una
# cuenta de Atalaya comprometida podria dejar ahi una propia. Asi solo crean SYSTEM y administradores.
$sddlCarpeta = 'D:P(A;CI;FA;;;BA)(A;OI;0x1f019f;;;BA)(A;CI;FA;;;SY)(A;OI;0x1f019f;;;SY)(A;CI;FR;;;AU)(A;OICIIO;FA;;;CO)'

function Test-Administrador {
    $usuario = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($usuario)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Get-TareaAtalaya([string]$nombre) {
    Get-ScheduledTask -TaskPath $carpeta -TaskName $nombre -ErrorAction SilentlyContinue
}

function Remove-TareaAtalaya([string]$nombre) {
    if (Get-TareaAtalaya $nombre) {
        Stop-ScheduledTask -TaskPath $carpeta -TaskName $nombre
        Unregister-ScheduledTask -TaskPath $carpeta -TaskName $nombre -Confirm:$false
        Write-Output "Quitada: $nombre"
    }
}

function Invoke-Icacls {
    # /L: sobre un enlace actua en el enlace, nunca en su destino.
    $salida = & icacls.exe @args /L /Q
    if ($LASTEXITCODE -ne 0) { throw "icacls $($args -join ' ') fallo: $salida" }
}

function Set-DerechosDeCuenta([string]$sid, [bool]$agregar) {
    if (-not ('AtalayaLsa' -as [type])) {
        Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Security.Principal;
public static class AtalayaLsa {
    [StructLayout(LayoutKind.Sequential)]
    struct Atributos { public int Length; public IntPtr a; public IntPtr b; public int c; public IntPtr d; public IntPtr e; }
    [StructLayout(LayoutKind.Sequential)]
    struct Cadena { public ushort Length; public ushort Maximum; public IntPtr Buffer; }
    [DllImport("advapi32.dll")] static extern uint LsaOpenPolicy(IntPtr s, ref Atributos a, int acceso, out IntPtr p);
    [DllImport("advapi32.dll")] static extern uint LsaAddAccountRights(IntPtr p, byte[] sid, Cadena[] d, int n);
    [DllImport("advapi32.dll")] static extern uint LsaRemoveAccountRights(IntPtr p, byte[] sid, bool todos, Cadena[] d, int n);
    [DllImport("advapi32.dll")] static extern uint LsaClose(IntPtr p);
    [DllImport("advapi32.dll")] static extern int LsaNtStatusToWinError(uint s);
    static void Comprobar(uint s) { if (s != 0) throw new Win32Exception(LsaNtStatusToWinError(s)); }
    public static void Cambiar(string sid, string derecho, bool agregar) {
        var s = new SecurityIdentifier(sid);
        var bytes = new byte[s.BinaryLength];
        s.GetBinaryForm(bytes, 0);
        var atributos = new Atributos();
        IntPtr politica;
        Comprobar(LsaOpenPolicy(IntPtr.Zero, ref atributos, 0x00000810, out politica));
        var cadena = new Cadena { Buffer = Marshal.StringToHGlobalUni(derecho), Length = (ushort)(derecho.Length * 2), Maximum = (ushort)((derecho.Length + 1) * 2) };
        try {
            var lista = new[] { cadena };
            Comprobar(agregar ? LsaAddAccountRights(politica, bytes, lista, 1) : LsaRemoveAccountRights(politica, bytes, false, lista, 1));
        } finally { Marshal.FreeHGlobal(cadena.Buffer); LsaClose(politica); }
    }
}
'@
    }
    foreach ($derecho in $derechos) { [AtalayaLsa]::Cambiar($sid, $derecho, $agregar) }
}

function Get-SidsDeCuentas {
    @($cuentas | ForEach-Object { (Get-LocalUser -Name $_ -ErrorAction SilentlyContinue).SID.Value } |
            Where-Object { $_ })
}

function Get-CarpetaDeTareas {
    $planificador = New-Object -ComObject Schedule.Service
    $planificador.Connect()
    try { return $planificador.GetFolder($carpeta.TrimEnd('\')) }
    catch { return $planificador.GetFolder('\').CreateFolder($carpeta.Trim('\')) }
}

# Cerrada: protegida (sin herencia) y sin permiso de escritura para cuentas comunes.
function Test-CarpetaDeTareas {
    $sddl = (Get-CarpetaDeTareas).GetSecurityDescriptor(4)
    return $sddl -match '^D:P' -and
        $sddl -notmatch '\(A;[^;]*;[^;]*(FA|FW|GA|GW|0x[0-9a-fA-F]+)[^;]*;;;(AU|BU|WD|IU|NS|LS)\)'
}

function Set-CarpetaDeTareas { (Get-CarpetaDeTareas).SetSecurityDescriptor($sddlCarpeta, 0) }

# Tareas de las cuentas de Atalaya que no creo el instalador. Con la carpeta cerrada, las de
# \Atalaya\ son del instalador (de esta u otra instalacion). Devuelve cuantas quito.
function Remove-TareasAjenas([string[]]$sids, [bool]$carpetaCerrada) {
    $quitadas = 0
    foreach ($tarea in @(Get-ScheduledTask -ErrorAction SilentlyContinue)) {
        $id = "$($tarea.Principal.UserId)"
        $deAtalaya = $id -match '(^|\\)atalaya-(servicios|update)$' -or ($id -and $sids -contains $id)
        if (-not $deAtalaya) { continue }
        if ($carpetaCerrada -and $tarea.TaskPath -eq $carpeta) { continue }
        Unregister-ScheduledTask -TaskPath $tarea.TaskPath -TaskName $tarea.TaskName -Confirm:$false
        $quitadas++
        if ($tarea.TaskPath -eq $carpeta) {
            Write-Output ("Quitada $($tarea.TaskPath)$($tarea.TaskName): la carpeta no estaba cerrada. " +
                'Si era de otra instalacion, reinstalala desde su clon.') | Out-Host
        }
        else {
            Write-Output ("ATENCION: quitada la tarea $($tarea.TaskPath)$($tarea.TaskName) de $id, que no " +
                'creo el instalador. Puede ser un servicio comprometido: revisa los logs.') | Out-Host
        }
    }
    return $quitadas
}

# Antes de tocar permisos no puede quedar nada vivo de estas cuentas (tampoco procesos huerfanos).
function Stop-ProcesosDeCuentas {
    foreach ($intento in 1..10) {
        $vivos = @(Get-CimInstance Win32_Process | Where-Object {
                $dueno = Invoke-CimMethod -InputObject $_ -MethodName GetOwner -ErrorAction SilentlyContinue
                $dueno -and $cuentas -contains $dueno.User -and $dueno.Domain -eq $env:COMPUTERNAME
            })
        if (-not $vivos) { return }
        $vivos | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -Confirm:$false -ErrorAction SilentlyContinue }
        Start-Sleep -Milliseconds 500
    }
    throw 'Quedan procesos de las cuentas de Atalaya: reinicia el equipo y vuelve a intentarlo.'
}

# La actualizacion ya no tiene tarea ni cuenta: se quita la de una instalacion anterior. Sin
# procesos suyos vivos (ver Stop-ProcesosDeCuentas). Las cuentas se comparten entre instalaciones:
# si otra instalacion sigue con su tarea Actualizacion, la cuenta se queda hasta reinstalarla.
function Remove-CuentaActualizacion {
    $cuenta = Get-LocalUser -Name $cuentaActualizacion -ErrorAction SilentlyContinue
    if (-not $cuenta) { return }
    $sid = $cuenta.SID.Value
    $usadas = @(Get-ScheduledTask -TaskPath $carpeta -ErrorAction SilentlyContinue | Where-Object {
            $id = "$($_.Principal.UserId)"
            $id -match "(^|\\)$([regex]::Escape($cuentaActualizacion))$" -or $id -eq $sid
        })
    if ($usadas) {
        $lista = ($usadas | ForEach-Object { $_.TaskName }) -join ', '
        Write-Output "La cuenta $cuentaActualizacion sigue en uso por: $lista. Reinstala esa instalacion para quitarla."
        return
    }
    Invoke-Icacls $raiz /remove "*$sid" /T /C
    Invoke-Icacls $env:USERPROFILE /remove:d "*$sid" /C
    foreach ($superior in Get-CarpetasSuperiores) { Invoke-Icacls $superior /remove:d "*$sid" }
    Set-DerechosDeCuenta $sid $false
    $perfil = Get-CimInstance Win32_UserProfile -Filter "SID='$sid'"
    if ($perfil -and -not $perfil.Loaded) { $perfil | Remove-CimInstance -Confirm:$false }
    Remove-ItemProperty -Path $ocultas -Name $cuentaActualizacion -ErrorAction SilentlyContinue
    Remove-LocalUser -Name $cuentaActualizacion
    Write-Output "Cuenta quitada: $cuentaActualizacion (la actualizacion ahora es manual)"
}

# En data/ escribe el servicio. Un enlace plantado ahi haria que un cambio de permisos hecho como
# administrador alcance otro archivo (un enlace duro comparte sus permisos con el original).
function Assert-SinEnlaces([string]$directorio) {
    if (-not (Test-Path -LiteralPath $directorio)) { return }
    $pendientes = New-Object System.Collections.Stack
    $pendientes.Push((Get-Item -LiteralPath $directorio -Force))
    while ($pendientes.Count) {
        $elemento = $pendientes.Pop()
        if ($elemento.LinkType -or ($elemento.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "$($elemento.FullName) es un enlace: revisalo y borralo antes de seguir."
        }
        if ($elemento.PSIsContainer) {
            Get-ChildItem -LiteralPath $elemento.FullName -Force | ForEach-Object { $pendientes.Push($_) }
        }
    }
}

# Carpeta de las copias de la base (BACKUP_DIR). La regla es la del servicio: la resuelve Node.
function Get-CarpetaDeRespaldos([string]$node) {
    $anterior = [Console]::OutputEncoding
    [Console]::OutputEncoding = [Text.Encoding]::UTF8
    try { $ruta = & $node (Join-Path $raiz 'scripts\produccion\ruta-respaldos.ts') }
    finally { [Console]::OutputEncoding = $anterior }
    if ($LASTEXITCODE -ne 0 -or -not $ruta) { throw 'No se pudo leer BACKUP_DIR del .env.' }
    return "$ruta".TrimEnd('\')
}

# Se le cambian los permisos a toda la carpeta: tiene que ser nueva, estar vacia o ser ya de
# Atalaya (con su ancla), nunca una carpeta con otras cosas.
function Assert-CarpetaDeRespaldos([string]$directorio) {
    $perfiles = Split-Path $env:USERPROFILE -Parent
    if ($directorio -notmatch '^[A-Za-z]:\\.') {
        throw "BACKUP_DIR es ${directorio}: debe ser una carpeta de un disco local, no su raiz."
    }
    if ("$directorio\".StartsWith("$perfiles\", [StringComparison]::OrdinalIgnoreCase)) {
        throw "BACKUP_DIR es ${directorio}: las cuentas de Atalaya no entran en $perfiles."
    }
    if (-not (Test-Path -LiteralPath $directorio)) { return }
    Assert-SinEnlaces $directorio
    $contenido = @(Get-ChildItem -LiteralPath $directorio -Force)
    if ($contenido.Count -and -not (Test-Path -LiteralPath (Join-Path $directorio 'ancla.txt'))) {
        throw "BACKUP_DIR es $directorio y ya tiene archivos: usa una carpeta nueva o vacia."
    }
}

# El servicio lista, crea y borra copias, pero no puede borrar ni renombrar la carpeta, que no
# queda vacia gracias a su ancla. El usuario la lee y la sincroniza (por ejemplo, con Google Drive).
function Set-PermisosDeRespaldos([string]$directorio, [string]$usuario, [string]$servicios) {
    Assert-CarpetaDeRespaldos $directorio
    New-Item -ItemType Directory -Force $directorio | Out-Null
    $anclaCopias = Join-Path $directorio 'ancla.txt'
    if (Test-Path -LiteralPath $anclaCopias) { Remove-Item -LiteralPath $anclaCopias -Force }
    Invoke-Icacls $directorio /inheritance:r /grant:r `
        '*S-1-5-18:(OI)(CI)(F)' '*S-1-5-32-544:(OI)(CI)(F)' "*${usuario}:(OI)(CI)(F)"
    if (@(Get-ChildItem -LiteralPath $directorio -Force).Count) {
        Invoke-Icacls "$directorio\*" /reset /T /C
    }
    Invoke-Icacls $directorio /grant "*${servicios}:(RX)" "*${servicios}:(W)" "*${servicios}:(OI)(CI)(IO)(M)"
    Invoke-Icacls $directorio /setowner '*S-1-5-32-544'
    Set-Content -LiteralPath $anclaCopias -Encoding ASCII -Value 'Lo crea el instalador de Atalaya: no lo borres.'
    Invoke-Icacls $anclaCopias /setowner '*S-1-5-32-544'
    Invoke-Icacls $anclaCopias /inheritance:r /grant:r '*S-1-5-18:(F)' '*S-1-5-32-544:(F)' "*${usuario}:(F)" `
        "*${servicios}:(R)"
}

# Carpetas que contienen al clon, hasta la raiz del disco.
function Get-CarpetasSuperiores {
    $actual = Split-Path $raiz -Parent
    while ($actual) {
        $actual
        $actual = Split-Path $actual -Parent
    }
}

# Node busca modulos en node_modules de cada carpeta superior, y en la raiz del disco cualquier
# cuenta puede crear carpetas: sin esto, el servicio podria plantar codigo que despues ejecutas tu.
function Set-CarpetasSuperiores([string[]]$sids) {
    foreach ($superior in Get-CarpetasSuperiores) {
        $plantado = Join-Path $superior 'node_modules'
        if (Test-Path -LiteralPath $plantado) {
            throw "Existe ${plantado}: revisalo y borralo, o instala el clon en otra carpeta."
        }
        # Sin herencia: solo impide crear, borrar o cambiar permisos en esa carpeta.
        foreach ($sid in $sids) { Invoke-Icacls $superior /deny "*${sid}:(WD,AD,DC,WDAC,WO)" }
    }
}

# Crea la cuenta si falta y devuelve su SID. La contrasena de creacion la reemplaza
# Set-ClaveDeCuenta.
function Install-Cuenta([string]$nombre) {
    $cuenta = Get-LocalUser -Name $nombre -ErrorAction SilentlyContinue
    if (-not $cuenta) {
        $bytes = New-Object byte[] 32
        [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
        $clave = ConvertTo-SecureString ('Aa1!' + [Convert]::ToBase64String($bytes)) -AsPlainText -Force
        $cuenta = New-LocalUser -Name $nombre -Password $clave -PasswordNeverExpires `
            -UserMayNotChangePassword -Description 'Atalaya (solo tareas programadas)'
        Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $cuenta
        Write-Output "Cuenta creada: $nombre" | Out-Host
    }
    $esAdmin = Get-LocalGroupMember -SID 'S-1-5-32-544' | Where-Object { $_.SID -eq $cuenta.SID }
    if ($esAdmin) { throw "La cuenta $nombre es administradora: quitala del grupo y vuelve a instalar." }
    Set-DerechosDeCuenta $cuenta.SID.Value $true
    if (-not (Test-Path $ocultas)) { New-Item -Path $ocultas -Force | Out-Null }
    New-ItemProperty -Path $ocultas -Name $nombre -Value 0 -PropertyType DWord -Force | Out-Null
    return $cuenta.SID.Value
}

# Contrasenas de esta corrida: solo en memoria, nunca en un archivo ni en la salida.
$claves = @{}

# Este Windows no deja registrar tareas S4U para otra cuenta, ni siquiera a un administrador
# (E_ACCESSDENIED): las tareas usan una contrasena, que el Programador guarda en su almacen
# protegido. Pone una aleatoria nueva y actualiza la que guardan las tareas ya registradas de la
# cuenta (de esta u otra instalacion), que si no dejarian de arrancar.
function Set-ClaveDeCuenta([string]$nombre) {
    $bytes = New-Object byte[] 32
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $clave = 'Aa1!' + [Convert]::ToBase64String($bytes)
    Set-LocalUser -Name $nombre -Password (ConvertTo-SecureString $clave -AsPlainText -Force)
    $sid = (Get-LocalUser -Name $nombre).SID.Value
    $carpetaTareas = Get-CarpetaDeTareas
    foreach ($tarea in @($carpetaTareas.GetTasks(1))) {
        $definicion = $tarea.Definition
        $id = "$($definicion.Principal.UserId)"
        if ($id -match "(^|\\)$([regex]::Escape($nombre))$" -or $id -eq $sid) {
            # 4: actualizar; 1: inicio con contrasena. Conserva el resto de la definicion.
            $carpetaTareas.RegisterTaskDefinition($tarea.Name, $definicion, 4,
                "$env:COMPUTERNAME\$nombre", $clave, 1) | Out-Null
        }
    }
    $script:claves[$nombre] = $clave
}

function Assert-Requisitos([string]$node) {
    $perfiles = Split-Path $env:USERPROFILE -Parent
    if ("$raiz\".StartsWith("$perfiles\", [StringComparison]::OrdinalIgnoreCase)) {
        throw "El clon esta en $raiz. Instalalo fuera de $perfiles (por ejemplo C:\atalaya-prod)."
    }
    if (-not $node.StartsWith("$env:ProgramFiles\", [StringComparison]::OrdinalIgnoreCase)) {
        throw "Node esta en $node. Instala Node para todos los usuarios (en $env:ProgramFiles)."
    }
    # Los scripts usan Git por esta ruta, sin buscarlo en el PATH.
    $git = Join-Path $env:ProgramFiles 'Git\cmd\git.exe'
    if (-not (Test-Path -LiteralPath $git)) {
        throw "No esta $git. Instala Git para todos los usuarios (en $env:ProgramFiles)."
    }
    if (-not (Test-Path (Join-Path $raiz '.env'))) { throw 'Falta el .env.' }
    $baseFuera = Get-Content (Join-Path $raiz '.env') | Where-Object {
        $_ -match '^\s*(export\s+)?DB_PATH\s*=' -and
        $_ -notmatch '=\s*["'']?(\./)?data/[^/\\"''\s#]+["'']?\s*(#.*)?$'
    }
    if ($baseFuera) { throw 'DB_PATH debe ser un archivo directamente dentro de data/.' }
    if (-not (Test-Path (Join-Path $raiz 'operacion\actualizador\estado.json'))) {
        throw 'Primero corre: npm run actualizar'
    }
    Assert-CarpetaDeRespaldos (Get-CarpetaDeRespaldos $node)
}

# Solo estas identidades acceden al clon: el servicio lee, y tu usuario (que actualiza) escribe.
function Set-PermisosDelClon([string]$usuario, [string]$servicios) {
    $datos = Join-Path $raiz 'data'
    Assert-SinEnlaces $datos
    Invoke-Icacls $raiz /inheritance:r /grant:r `
        '*S-1-5-18:(OI)(CI)(F)' '*S-1-5-32-544:(OI)(CI)(F)' "*${usuario}:(OI)(CI)(F)" `
        "*${servicios}:(OI)(CI)(RX)"
    # Todo lo de adentro vuelve a heredar, sin permisos propios que hayan quedado.
    Invoke-Icacls "$raiz\*" /reset /T /C
    New-Item -ItemType Directory -Force $datos | Out-Null
    # Se crea ya, para que la comprobacion pruebe sus permisos y no una carpeta que falta.
    New-Item -ItemType Directory -Force (Join-Path $raiz 'operacion\control') | Out-Null
    # data/ no hereda del clon.
    Invoke-Icacls $datos /inheritance:r /grant:r `
        '*S-1-5-18:(OI)(CI)(F)' '*S-1-5-32-544:(OI)(CI)(F)' "*${usuario}:(OI)(CI)(F)"
    # En data/ el servicio lista, crea y modifica archivos, pero no puede borrar ni renombrar la
    # carpeta. Sin herencia del clon, la lectura de la propia carpeta hay que darla aparte.
    Invoke-Icacls $datos /grant "*${servicios}:(RX)" "*${servicios}:(W)" "*${servicios}:(OI)(CI)(IO)(M)"
    # Si data/ fuera de una de las cuentas, podria darse permiso para borrar el ancla.
    Invoke-Icacls $datos /setowner '*S-1-5-32-544'
    # Ya sin procesos de las cuentas y sin enlaces: se recrea para que sea del administrador.
    if (Test-Path -LiteralPath $ancla) { Remove-Item -LiteralPath $ancla -Force }
    Set-Content -LiteralPath $ancla -Encoding ASCII -Value ('Lo crea el instalador de Atalaya: mientras ' +
        'exista, data/ no se puede convertir en un enlace. No lo borres.')
    Invoke-Icacls $ancla /setowner '*S-1-5-32-544'
    Invoke-Icacls $ancla /inheritance:r /grant:r '*S-1-5-18:(F)' '*S-1-5-32-544:(F)' "*${usuario}:(F)" `
        "*${servicios}:(R)"
}

# El ancla existe, es un archivo comun, solo la leen las cuentas y ni ella ni data/ son de ellas.
function Assert-Ancla([string[]]$sids) {
    $datos = Join-Path $raiz 'data'
    $item = Get-Item -LiteralPath $ancla -Force -ErrorAction SilentlyContinue
    if (-not $item -or $item.PSIsContainer -or $item.LinkType -or
        ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Falta $ancla o no es un archivo comun: reinstala con npm run servicio:instalar."
    }
    foreach ($ruta in @($datos, $ancla)) {
        $dueno = (Get-Acl -LiteralPath $ruta).GetOwner([Security.Principal.SecurityIdentifier]).Value
        if ($sids -contains $dueno) { throw "$ruta es de una cuenta de Atalaya: reinstala." }
    }
    $acl = Get-Acl -LiteralPath $ancla
    if (-not $acl.AreAccessRulesProtected) { throw "$ancla hereda permisos: reinstala." }
    $lectura = [int][Security.AccessControl.FileSystemRights]'Read, Synchronize'
    foreach ($regla in $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])) {
        $deCuenta = $sids -contains $regla.IdentityReference.Value -and $regla.AccessControlType -eq 'Allow'
        if ($deCuenta -and ([int]$regla.FileSystemRights -band -bnot $lectura)) {
            throw "Las cuentas de Atalaya pueden hacer mas que leer ${ancla}: reinstala."
        }
    }
}

# Una actualizacion en marcha (la que lanzaste a mano; latido reciente) se cortaria al detener los
# procesos.
function Assert-SinActualizacion {
    $senal = Join-Path $raiz 'operacion\actualizador\senal.json'
    if (-not (Test-Path -LiteralPath $senal)) { return }
    try { $latido = [long](Get-Content -LiteralPath $senal -Raw | ConvertFrom-Json).latido } catch { return }
    $ahora = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    if ([Math]::Abs($ahora - $latido) -lt 60000) {
        throw 'Hay una actualizacion en marcha: espera a que termine y vuelve a intentarlo.'
    }
}

function Register-Tareas([string]$node) {
    # Prioridad normal: con la prioridad por defecto (7) la compilacion tardaba minutos.
    $prioridad = 4
    $cadaMinuto = @(
        (New-ScheduledTaskTrigger -AtStartup),
        # Si el proceso ya corre, no hace nada; si no, lo lanza.
        (New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 1))
    )
    $definiciones = @(
        @{ Nombre = $tareaServicio; Cuenta = $cuentaServicios; Limite = [TimeSpan]::Zero
            Texto = 'gateway, servicios y web'
            Argumentos = 'scripts\produccion\servicio.ts --tarea' }
    )
    foreach ($d in $definiciones) {
        $ajustes = New-ScheduledTaskSettingsSet `
            -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
            -ExecutionTimeLimit $d.Limite -MultipleInstances IgnoreNew -Priority $prioridad
        $accionNode = New-ScheduledTaskAction -Execute $node -Argument $d.Argumentos -WorkingDirectory $raiz
        Register-ScheduledTask -Force -TaskPath $carpeta -TaskName $d.Nombre `
            -Description "Atalaya: $($d.Texto) ($raiz)" `
            -Action $accionNode -Trigger $cadaMinuto -Settings $ajustes -RunLevel Limited `
            -User "$env:COMPUTERNAME\$($d.Cuenta)" -Password $claves[$d.Cuenta] | Out-Null
    }
}

# Corre una tarea temporal con cada cuenta que verifica lo que puede y lo que no.
function Test-Permisos([string]$node) {
    $correcto = $true
    $ajenos = @($env:USERPROFILE) + @('.claude', '.claude.json', '.gitconfig', '.config', '.ssh' |
            ForEach-Object { Join-Path $env:USERPROFILE $_ }) |
        Where-Object { Test-Path -LiteralPath $_ }
    $argumentosAjenos = ($ajenos | ForEach-Object { "--ajeno `"$_`"" }) -join ' '
    # La raiz de un disco termina en \, que escaparia la comilla de cierre.
    $argumentosSuperiores = (Get-CarpetasSuperiores |
            ForEach-Object { "--superior `"$($_ -replace '\\$', '\\')`"" }) -join ' '
    # La coma evita que PowerShell aplane el par (cuenta, rol) en dos valores sueltos.
    foreach ($prueba in @(,@($cuentaServicios, 'servicios'))) {
        $cuenta, $rol = $prueba
        $nombre = "Comprobacion $rol ($sufijo)"
        $resultado = Join-Path $raiz "data\permisos-$rol.json"
        if (Test-Path $resultado) { Remove-Item $resultado -Force }
        $accionNode = New-ScheduledTaskAction -Execute $node -WorkingDirectory $raiz `
            -Argument "scripts\produccion\permisos.ts $argumentosAjenos $argumentosSuperiores"
        # Sin esto, Windows no la arranca si el equipo esta a bateria (la configuracion por defecto).
        $ajustesPrueba = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
            -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
        Register-ScheduledTask -Force -TaskPath $carpeta -TaskName $nombre -Action $accionNode `
            -Settings $ajustesPrueba -RunLevel Limited -User "$env:COMPUTERNAME\$cuenta" `
            -Password $claves[$cuenta] | Out-Null
        try {
            $inicio = Get-Date
            Start-ScheduledTask -TaskPath $carpeta -TaskName $nombre
            $limite = $inicio.AddSeconds(120)
            while (-not (Test-Path $resultado) -and (Get-Date) -lt $limite) { Start-Sleep -Milliseconds 500 }
            if (-not (Test-Path $resultado)) {
                $info = Get-ScheduledTaskInfo -TaskPath $carpeta -TaskName $nombre
                $detalle = if ($info.LastRunTime -lt $inicio) { 'la tarea no llego a arrancar' }
                else { "la tarea devolvio $($info.LastTaskResult)" }
                Write-Output "FALLA ${cuenta}: sin resultado ($detalle)" | Out-Host
                $correcto = $false
                continue
            }
            Assert-SinEnlaces $resultado
            foreach ($r in (Get-Content $resultado -Raw -Encoding UTF8 | ConvertFrom-Json)) {
                if (-not $r.bien) { $correcto = $false }
                $marca = if ($r.bien) { 'bien ' } else { 'FALLA' }
                Write-Output "$marca ${cuenta}: $($r.prueba)" | Out-Host
            }
        }
        finally {
            Remove-TareaAtalaya $nombre | Out-Null
            if (Test-Path $resultado) { Remove-Item $resultado -Force }
        }
    }
    return $correcto
}

if ($Accion -eq 'estado') {
    if (Get-TareaAtalaya $tareaActualizacion) {
        Write-Output "${tareaActualizacion}: tarea vieja (la actualizacion ahora es manual). Corre npm run servicio:instalar como administrador para quitarla."
    }
    foreach ($nombre in $nombres) {
        $tarea = Get-TareaAtalaya $nombre
        if (-not $tarea) {
            Write-Output "${nombre}: no instalada"
            continue
        }
        $info = $tarea | Get-ScheduledTaskInfo
        Write-Output "${nombre}: $($tarea.State), cuenta $($tarea.Principal.UserId)"
        Write-Output "  Ultima ejecucion:  $($info.LastRunTime) (resultado $($info.LastTaskResult))"
        Write-Output "  Proxima ejecucion: $($info.NextRunTime)"
    }
    exit 0
}

if (-not (Test-Administrador)) {
    Write-Error 'Abre PowerShell como administrador y vuelve a correr el comando.'
}

if ($Accion -eq 'desinstalar') {
    foreach ($nombre in @($nombres) + $tareaActualizacion) { Remove-TareaAtalaya $nombre }
    Remove-TareasAjenas (Get-SidsDeCuentas) (Test-CarpetaDeTareas) | Out-Null
    Stop-ProcesosDeCuentas
    Assert-SinEnlaces (Join-Path $raiz 'data')
    # Las copias de la base se conservan; solo se les quitan los permisos de las cuentas.
    try {
        $copias = Get-CarpetaDeRespaldos (Get-Command node).Source
        if (Test-Path -LiteralPath $copias) {
            Assert-SinEnlaces $copias
            foreach ($sid in Get-SidsDeCuentas) { Invoke-Icacls $copias /remove "*$sid" /T /C }
            Write-Output "Las copias de la base quedan en $copias."
        }
    }
    catch { Write-Warning "No se tocaron los permisos de la carpeta de respaldos: $_" }
    # Las cuentas se comparten entre instalaciones: se quitan con la ultima.
    $otras = Get-ScheduledTask -TaskPath $carpeta -ErrorAction SilentlyContinue
    foreach ($nombre in $cuentas) {
        $cuenta = Get-LocalUser -Name $nombre -ErrorAction SilentlyContinue
        if (-not $cuenta) { continue }
        $sid = $cuenta.SID.Value
        Invoke-Icacls $raiz /remove "*$sid" /T /C
        if ($otras) { continue }
        Invoke-Icacls $env:USERPROFILE /remove:d "*$sid" /C
        foreach ($superior in Get-CarpetasSuperiores) { Invoke-Icacls $superior /remove:d "*$sid" }
        Set-DerechosDeCuenta $sid $false
        $perfil = Get-CimInstance Win32_UserProfile -Filter "SID='$sid'"
        if ($perfil -and -not $perfil.Loaded) { $perfil | Remove-CimInstance -Confirm:$false }
        Remove-ItemProperty -Path $ocultas -Name $nombre -ErrorAction SilentlyContinue
        Remove-LocalUser -Name $nombre
        Write-Output "Cuenta quitada: $nombre"
    }
    exit 0
}

$node = (Get-Command node).Source

# Los secretos de la cuenta del servicio viven en un archivo cifrado con DPAPI de equipo
# (SECRETS_BACKEND=machine), en %ProgramData%\Atalaya\<id>. No usan el Administrador de credenciales:
# ese es de cada usuario y se pierde cuando se resetea la contrasena de la cuenta, algo que
# "instalar" y "comprobar" hacen a proposito. Esta accion corre secretos.ts como administrador,
# sin tareas ni cambios de contrasena. La carpeta es de los administradores; el servicio solo lee.
function Assert-Propietario([string]$ruta) {
    $permitidos = @('BUILTIN\Administrators', 'NT AUTHORITY\SYSTEM', 'NT SERVICE\TrustedInstaller')
    $propietario = (Get-Acl -LiteralPath $ruta).Owner
    if ($permitidos -notcontains $propietario) {
        throw "$ruta es de $propietario y no de un administrador: revisalo y borralo antes de seguir."
    }
}

# La carpeta puede haberla creado antes cualquier cuenta (ProgramData deja crear carpetas): no se
# usa una que ya exista salvo que sea de un administrador y no tenga enlaces.
function Initialize-CarpetaDeSecretos([string]$directorio, [string]$sid) {
    $datos = [IO.Path]::GetFullPath($env:ProgramData)
    $directorio = [IO.Path]::GetFullPath($directorio)
    if (-not $directorio.StartsWith("$datos\", [StringComparison]::OrdinalIgnoreCase)) {
        throw "La carpeta de secretos ($directorio) no esta dentro de $datos."
    }
    $padre = Split-Path $directorio -Parent
    foreach ($carpetaSecretos in @($padre, $directorio)) {
        if (Test-Path -LiteralPath $carpetaSecretos) {
            Assert-SinEnlaces $carpetaSecretos
            Assert-Propietario $carpetaSecretos
        }
        else { New-Item -ItemType Directory -Path $carpetaSecretos | Out-Null }
        # Administradores y SYSTEM, todo; la cuenta del servicio, solo leer (sin heredar de ProgramData).
        Invoke-Icacls $carpetaSecretos /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' "*${sid}:(OI)(CI)RX"
    }
}

function Invoke-SecretosDelServicio([string]$node) {
    if (-not $Operacion) { throw 'Falta -Operacion (set, delete, list o migrar).' }
    if ($Operacion -in @('set', 'delete') -and -not $Secreto) { throw "La operacion $Operacion pide -Secreto." }
    $cuenta = Get-LocalUser -Name $cuentaServicios -ErrorAction SilentlyContinue
    if (-not $cuenta) { throw "No existe la cuenta ${cuentaServicios}: primero npm run servicio:instalar." }
    Push-Location $raiz
    try {
        # Se junta toda la salida: con "Select-Object -First 1" PowerShell corta el proceso antes de
        # que termine y deja $LASTEXITCODE en -1, aunque la ruta haya salido bien.
        $salida = @(& $node --import tsx scripts\secretos.ts ruta-equipo)
        if ($LASTEXITCODE -ne 0 -or -not $salida) { throw 'No se pudo calcular la carpeta de secretos.' }
        $directorio = "$($salida[-1])".Trim()
        Initialize-CarpetaDeSecretos $directorio $cuenta.SID.Value
        $argumentos = @('--import', 'tsx', 'scripts\secretos.ts', $Operacion)
        if ($Secreto) { $argumentos += $Secreto }
        $argumentos += @('--almacen', 'equipo')
        & $node @argumentos
        if ($LASTEXITCODE -ne 0) { throw "La operacion $Operacion fallo (ver arriba)." }
    }
    finally { Pop-Location }
}

if ($Accion -eq 'secretos') {
    Invoke-SecretosDelServicio $node
    exit 0
}

# Como administrador no se toca nada de data/ con procesos de las cuentas vivos: uno comprometido
# podria cambiar un archivo por un enlace entre la revision y el uso. Se detiene el servicio
# mientras dura la comprobacion y despues se vuelve a lanzar.
if ($Accion -eq 'comprobar') {
    Assert-SinActualizacion
    $cerrada = Test-CarpetaDeTareas
    $instaladas = @($nombres | Where-Object { Get-TareaAtalaya $_ })
    foreach ($nombre in $instaladas) { Disable-ScheduledTask -TaskPath $carpeta -TaskName $nombre | Out-Null }
    try {
        $sids = Get-SidsDeCuentas
        $ajenas = Remove-TareasAjenas $sids $cerrada
        Stop-ProcesosDeCuentas
        Assert-SinEnlaces (Join-Path $raiz 'data')
        Assert-Ancla $sids
        Assert-SinEnlaces (Get-CarpetaDeRespaldos $node)
        Set-ClaveDeCuenta $cuentaServicios
        $correcto = Test-Permisos $node
        if (-not $cerrada) {
            Write-Output "FALLA la carpeta $carpeta del Programador deja crear tareas a cualquier cuenta."
            $correcto = $false
        }
        if ($ajenas) {
            Write-Output "FALLA habia $ajenas tareas de las cuentas que no creo el instalador (ya quitadas)."
            $correcto = $false
        }
    }
    finally {
        $claves.Clear()
        foreach ($nombre in $instaladas) { Enable-ScheduledTask -TaskPath $carpeta -TaskName $nombre | Out-Null }
        if ($instaladas -contains $tareaServicio) { Start-ScheduledTask -TaskPath $carpeta -TaskName $tareaServicio }
    }
    if ($correcto) { Write-Output 'Permisos correctos.'; exit 0 }
    Write-Error 'Hay permisos incorrectos (ver las lineas FALLA). Reinstala con npm run servicio:instalar.'
}

Assert-Requisitos $node
$cerrada = Test-CarpetaDeTareas
foreach ($nombre in @($nombres) + $tareaActualizacion) { Remove-TareaAtalaya $nombre }
Remove-TareasAjenas (Get-SidsDeCuentas) $cerrada | Out-Null
Stop-ProcesosDeCuentas
Remove-CuentaActualizacion
$usuario = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$sidServicios = Install-Cuenta $cuentaServicios
Set-ClaveDeCuenta $cuentaServicios
Set-PermisosDelClon $usuario $sidServicios
Assert-Ancla @($sidServicios)
Set-PermisosDeRespaldos (Get-CarpetaDeRespaldos $node) $usuario $sidServicios
Set-CarpetasSuperiores @($sidServicios)
Set-CarpetaDeTareas
# Tu perfil puede ser legible por cualquier cuenta local: se le niega a la del servicio.
Write-Output "Negando $env:USERPROFILE a las cuentas de Atalaya (puede tardar)..."
# Algun archivo en uso puede fallar; la comprobacion de abajo dice si lo importante quedo cerrado.
& icacls.exe $env:USERPROFILE /deny "*${sidServicios}:(OI)(CI)(RX)" /L /C /Q |
    Out-Null

if (-not (Test-Permisos $node)) {
    Write-Error 'No se instalan las tareas: hay permisos incorrectos (ver las lineas FALLA).'
}

Register-Tareas $node
$claves.Clear()
Start-ScheduledTask -TaskPath $carpeta -TaskName $tareaServicio
Write-Output "Instaladas en el Programador de tareas, carpeta ${carpeta}:"
Write-Output "  $tareaServicio"
Write-Output '  La actualizacion es manual: npm run actualizar'
Write-Output "Copias diarias de la base en $(Get-CarpetaDeRespaldos $node)"
