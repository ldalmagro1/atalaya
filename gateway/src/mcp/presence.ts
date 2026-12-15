/** Cuánto tarda en darse por desconectado un Claude Code que dejó de avisar. */
export const MCP_PRESENCE_TTL_MS = 90_000;

/**
 * Si hay un Claude Code conectado al MCP. El proceso stdio avisa cada pocos segundos (`ping`) y el
 * MCP por HTTP, en cada pedido; sin avisos por `ttlMs`, se da por desconectado. Vive en memoria:
 * tras reiniciar el gateway, los procesos abiertos vuelven a avisar enseguida.
 */
export class McpPresence {
  #lastSeen: number | null = null;

  constructor(
    private readonly ttlMs: number = MCP_PRESENCE_TTL_MS,
    private readonly now: () => number = Date.now,
  ) {}

  touch(): void {
    this.#lastSeen = this.now();
  }

  connected(): boolean {
    return this.#lastSeen !== null && this.now() - this.#lastSeen < this.ttlMs;
  }
}
