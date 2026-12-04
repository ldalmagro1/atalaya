import { useEffect, useState } from 'react';
import { Button } from '../../components/Button';

/** Un texto para pegar en Claude Code, con su botón de copiar. */
export function CopyText({
  label,
  text,
  disabled,
}: {
  label: string;
  text: string;
  disabled: boolean;
}) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => setState('idle'), [text]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('failed');
    }
  };

  return (
    <div className="space-y-1">
      <p className="font-bold">{label}</p>
      <div className="flex items-start gap-2">
        <pre className="min-w-0 flex-1 whitespace-pre-wrap break-words rounded-xl border border-background-200 bg-background-50 p-3">
          <code className="font-mono">{text}</code>
        </pre>
        <Button
          variant="secondary"
          className="shrink-0"
          aria-label={`Copiar: ${label}`}
          disabled={disabled}
          onClick={() => void copy()}
        >
          Copiar
        </Button>
      </div>
      <p role="status" className="text-sm text-text-600">
        {state === 'copied' && 'Texto copiado.'}
        {state === 'failed' && 'No se pudo copiar. Selecciona el texto y cópialo a mano.'}
      </p>
    </div>
  );
}
