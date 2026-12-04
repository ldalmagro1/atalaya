import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { AppError } from '@atalaya/core';

/** Lo que identifica a una entrega: si cambia, sus códigos dejan de valer. */
export interface Delivery {
  repo: string;
  prNumber: number;
  headSha: string;
  files: string[];
}

const CODE = /^(\d{1,4})-(\d{1,4})-([0-9a-f]{12})-([0-9a-f]{16})$/;

/** Huella del texto entregado: cambia si cambian el contexto, el historial, el foco o el PR. */
export function fingerprint(parts: string[]): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 12);
}

/**
 * Códigos que prueban que se leyó cada parte. Van firmados, así que no hace falta guardar nada
 * y no se pueden inventar.
 */
export function createPartCodes(secret: string) {
  const key = createHmac('sha256', secret).update('atalaya:part-codes').digest();

  const sign = (delivery: Delivery, part: number, total: number, print: string) =>
    createHmac('sha256', key)
      .update(
        JSON.stringify([
          delivery.repo.toLowerCase(),
          delivery.prNumber,
          delivery.headSha.toLowerCase(),
          [...delivery.files].sort(),
          part,
          total,
          print,
        ]),
      )
      .digest('hex')
      .slice(0, 16);

  return {
    issue(delivery: Delivery, part: number, total: number, print: string): string {
      return `${part}-${total}-${print}-${sign(delivery, part, total, print)}`;
    },

    /** Lanza si los códigos no son de esta entrega o falta alguna parte. */
    assertComplete(delivery: Delivery, codes: string[]): void {
      const seen = new Set<number>();
      const documents = new Set<string>();
      let total = 0;
      for (const code of codes) {
        const match = CODE.exec(code.trim());
        const [, part = '', count = '', print = '', signature = ''] = match ?? [];
        const expected = sign(delivery, Number(part), Number(count), print);
        if (!match || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
          throw new AppError(
            'INVALID_PART_CODES',
            'partCodes: hay un código que no corresponde a esta entrega. Usá los códigos de get_pr_for_review con el mismo repo, prNumber, headSha y files.',
            400,
          );
        }
        seen.add(Number(part));
        documents.add(`${count}-${print}`);
        total = Number(count);
      }
      if (documents.size > 1) {
        throw new AppError(
          'REVIEW_CONTENT_CHANGED',
          'El contenido cambió mientras leías las partes (contexto, historial, foco o datos del PR). Volvé a pedir todas las partes desde la 1.',
          409,
        );
      }
      const missing = Array.from({ length: total }, (_, index) => index + 1).filter(
        (part) => !seen.has(part),
      );
      if (total === 0 || missing.length > 0) {
        throw new AppError(
          'REVIEW_INCOMPLETE',
          `Faltan partes por leer (${missing.join(', ') || 'todas'}). Pedilas con get_pr_for_review y volvé a entregar la revisión con todos los códigos.`,
          409,
        );
      }
    },
  };
}
