import type { ReactNode } from 'react';
import { Badge, type BadgeVariant } from './Badge';
import { Card } from './Card';

export type CheckResult = 'ok' | 'fail' | 'warning' | 'info';

const badges: Record<CheckResult, { variant: BadgeVariant; label: string }> = {
  ok: { variant: 'success', label: 'Correcto' },
  fail: { variant: 'error', label: 'Falla' },
  warning: { variant: 'major', label: 'Atención' },
  info: { variant: 'neutral', label: 'Dato' },
};

export interface Check {
  name: string;
  result: CheckResult;
  /** Qué se comprueba. */
  validates: string;
  /** Qué se encontró. */
  detail: ReactNode;
  /** Lo que se refiere a GitHub usa su fuente. */
  github?: boolean;
}

export function CheckList({ checks }: { checks: Check[] }) {
  return (
    <Card>
      <ul className="divide-y divide-background-200">
        {checks.map(({ name, result, validates, detail, github }) => (
          <li
            key={name}
            className={`space-y-1 py-3 first:pt-0 last:pb-0 ${github ? 'font-github' : ''}`}
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className={`text-base ${github ? 'font-github' : ''}`}>{name}</h2>
              <Badge variant={badges[result].variant}>{badges[result].label}</Badge>
            </div>
            <p className="text-sm text-text-600">{validates}</p>
            <div>{detail}</div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
