import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { z } from 'zod';

/** Nombre del archivo, junto a la base (`data/`): la cuenta del servicio ya escribe ahí. */
export const JIRA_TOKEN_FILE = 'jira-oauth.json';

const tokensSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
});
export type JiraTokens = z.infer<typeof tokensSchema>;

const fileSchema = z.object({
  version: z.literal(1),
  iv: z.string(),
  tag: z.string(),
  data: z.string(),
});

export interface JiraTokenFile {
  /** `null` si no hay archivo o no se puede leer o descifrar: hay que volver a conectar. */
  read(): JiraTokens | null;
  /** Escritura atómica. Lanza si no se puede escribir. */
  write(tokens: JiraTokens): void;
  delete(): void;
  /** Lanza si la carpeta no admite crear, reemplazar y borrar un archivo. */
  probe(): void;
}

/**
 * Tokens OAuth de Jira cifrados con AES-256-GCM (ATAL-96). Cambian en cada refresco, así que no
 * caben en el almacén de secretos, que en la instalación permanente es de solo lectura para el
 * servicio. La clave se deriva del client secret, que sí vive ahí: sin él el archivo no sirve.
 */
export function createJiraTokenFile(path: string, clientSecret: string): JiraTokenFile {
  const key = Buffer.from(hkdfSync('sha256', clientSecret, 'atalaya', 'jira-oauth-tokens', 32));

  const replace = (target: string, content: string): void => {
    mkdirSync(dirname(target), { recursive: true });
    const temporary = `${target}.tmp`;
    writeFileSync(temporary, content, { encoding: 'utf8', mode: 0o600 });
    renameSync(temporary, target);
  };

  return {
    read() {
      try {
        const file = fileSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
        const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(file.iv, 'base64'), {
          authTagLength: 16,
        });
        decipher.setAuthTag(Buffer.from(file.tag, 'base64'));
        const plain = Buffer.concat([
          decipher.update(Buffer.from(file.data, 'base64')),
          decipher.final(),
        ]);
        return tokensSchema.parse(JSON.parse(plain.toString('utf8')));
      } catch {
        return null;
      }
    },
    write(tokens) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const data = Buffer.concat([cipher.update(JSON.stringify(tokens), 'utf8'), cipher.final()]);
      replace(
        path,
        JSON.stringify({
          version: 1,
          iv: iv.toString('base64'),
          tag: cipher.getAuthTag().toString('base64'),
          data: data.toString('base64'),
        }),
      );
    },
    delete() {
      rmSync(path, { force: true });
      rmSync(`${path}.tmp`, { force: true });
    },
    probe() {
      const target = `${path}.prueba`;
      replace(target, '1');
      replace(target, '2');
      rmSync(target);
    },
  };
}
