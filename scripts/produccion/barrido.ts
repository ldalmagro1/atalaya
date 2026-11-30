/**
 * Procesos sueltos de la cuenta del servicio. El supervisor solo termina a sus hijos: un proceso
 * que lance un servicio comprometido sobreviviría a la pausa y a «detenido». Con los servicios
 * detenidos, no debería quedar ningún otro proceso de la cuenta.
 */
import { execFile, type ExecFileException } from 'node:child_process';
import { userInfo } from 'node:os';
import { rutaSistema } from './programas.ts';

/** La única cuenta en la que se barre: con cualquier otra terminaría procesos de una persona. */
export const CUENTA_SERVICIOS = 'atalaya-servicios';

/** Tope de un barrido: si PowerShell no terminó, se lo corta y el barrido cuenta como fallido. */
export const LIMITE_BARRIDO_MS = 60_000;

/**
 * Termina los procesos de esta cuenta salvo este, el propio PowerShell y los hijos de ambos. Cada
 * uno tiene su consola (`conhost.exe`) como hijo: la del PowerShell nace con él, porque se lo
 * lanza sin ventana, y contarla daba un aviso de proceso sospechoso en cada barrido. Sin barra de
 * progreso: PowerShell la manda a stderr como CLIXML y tapa los errores en el log. Solo en
 * Windows.
 */
const SCRIPT = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$yo = __PID__
$simular = __SIMULAR__
$cuenta = "$env:USERDOMAIN\\$env:USERNAME"
$tasklist = Join-Path $env:SystemRoot 'System32\\tasklist.exe'
$mios = @(& $tasklist /FI "USERNAME eq $cuenta" /FO CSV /NH | ConvertFrom-Csv -Header Nombre, Pid |
    ForEach-Object { $_.Pid -as [int] } | Where-Object { $_ })
$hijos = @(Get-CimInstance Win32_Process -Filter "ParentProcessId=$yo OR ParentProcessId=$PID" |
    ForEach-Object { [int]$_.ProcessId })
$terminados = 0; $fallidos = 0
foreach ($p in $mios) {
    if ($p -eq $yo -or $p -eq $PID -or $hijos -contains $p) { continue }
    if ($simular) { $terminados++; continue }
    try { Stop-Process -Id $p -Force -ErrorAction Stop; $terminados++ }
    catch { if (Get-Process -Id $p -ErrorAction SilentlyContinue) { $fallidos++ } }
}
@{ terminados = $terminados; fallidos = $fallidos } | ConvertTo-Json -Compress
`;

export function puedeBarrer(porTarea: boolean): boolean {
  return (
    porTarea &&
    process.platform === 'win32' &&
    userInfo().username.toLowerCase() === CUENTA_SERVICIOS
  );
}

/** Por qué falló PowerShell, en una línea: el error que mostró, sin el XML de CLIXML. */
export function motivoDeFallo(error: ExecFileException, errores: string): string {
  const causa = error.killed
    ? `no terminó en ${LIMITE_BARRIDO_MS / 1000} s`
    : `PowerShell terminó con ${error.code ?? error.signal ?? 'un error'}`;
  const detalle = errores
    .replace(/^#< CLIXML/, '')
    .replace(/_x[0-9A-F]{4}_/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
  return detalle ? `${causa}: ${detalle}` : causa;
}

/** Con `simular`, solo cuenta lo que terminaría (para probarlo con cualquier cuenta). */
export function barrerProcesos(simular = false): Promise<{ terminados: number; fallidos: number }> {
  const powershell = rutaSistema('WindowsPowerShell', 'v1.0', 'powershell.exe');
  // Codificado: así las comillas del script no dependen de cómo Windows arma la línea de comandos.
  const script = SCRIPT.replace('__PID__', String(process.pid)).replace(
    '__SIMULAR__',
    simular ? '$true' : '$false',
  );
  const codificado = Buffer.from(script, 'utf16le').toString('base64');
  return new Promise((resolver, rechazar) => {
    execFile(
      powershell,
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', codificado],
      { encoding: 'utf8', timeout: LIMITE_BARRIDO_MS, windowsHide: true },
      (error, salida, errores) => {
        // El mensaje de `execFile` trae la línea de comandos, con el script codificado entero.
        if (error) return rechazar(new Error(motivoDeFallo(error, errores)));
        try {
          const { terminados, fallidos } = JSON.parse(salida) as Record<string, unknown>;
          if (!Number.isSafeInteger(terminados) || !Number.isSafeInteger(fallidos))
            throw new Error();
          resolver({ terminados: terminados as number, fallidos: fallidos as number });
        } catch {
          rechazar(new Error(`respuesta inesperada: ${salida.slice(0, 200)}`));
        }
      },
    );
  });
}
