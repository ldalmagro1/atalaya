import { Link } from 'react-router-dom';
import type {
  SprintSummary,
  SprintSummaryIssue,
  SprintSummaryItem,
  SprintSummaryLatest,
} from '@atalaya/contracts';
import { CopyText } from '../../components/CopyText';
import { KeyButton, KeyText, splitKeys, type KeyLinks } from '../../components/issueKeys';
import { MarkdownView } from '../../components/MarkdownView';
import { Modal } from '../../components/Modal';
import { Notice } from '../../components/Notice';
import { formatSavedAt } from './format';
import { summaryTexts } from './summaryText';

/**
 * El diálogo del resumen: cómo pedirlo si no hay, el último guardado y, si desde entonces entraron
 * o salieron historias, cuáles son y cómo pedir uno nuevo. El texto del resumen lo escribió Claude a
 * partir de Jira: se muestra como contenido no confiable.
 */
export function SummaryModal({
  latest,
  sprintName,
  repo,
  sprint,
  pointsOf,
  onKey,
  onClose,
}: {
  latest: SprintSummaryLatest;
  sprintName: string;
  /** `owner/nombre`. */
  repo: string;
  /** Lo elegido en el selector: `active` o el id de un sprint. */
  sprint: string;
  /** Los puntos de una historia del mapa; `null` si no está estimada o ya no está en él. */
  pointsOf: (key: string) => number | null;
  onKey: (key: string) => void;
  onClose: () => void;
}) {
  const { summary, changed, added, removed } = latest;
  const instructions = <Instructions repo={repo} sprint={sprint} />;

  if (!summary) {
    return (
      <Modal open wide title={`Generar resumen del ${sprintName}`} onClose={onClose}>
        <div className="space-y-4">
          <p className="text-text-600">
            Claude arma el resumen con los datos que calcula el mapa (avance, panel de acciones,
            riesgos y camino crítico) y lo guarda en Atalaya. La web no genera nada por su cuenta.
          </p>
          <section className="space-y-3">
            <h3 className="text-base">Pega esto en Claude Code</h3>
            {instructions}
          </section>
        </div>
      </Modal>
    );
  }

  const links: KeyLinks = {
    keys: new Set(
      [...summary.issues, ...added, ...removed]
        .map((issue) => issue.key)
        .concat([...summary.risks, ...summary.suggestions].flatMap((item) => item.issueKeys)),
    ),
    onKey,
  };

  return (
    <Modal open wide title={`Resumen del ${sprintName}`} onClose={onClose}>
      <div className="space-y-4">
        {changed && <Changes added={added} removed={removed} pointsOf={pointsOf} onKey={onKey} />}
        <LatestSummary summary={summary} links={links} />
        {changed ? (
          <section className="space-y-3 border-t border-background-200 pt-4">
            <h3 className="text-base">Armar un resumen nuevo con los cambios</h3>
            <p className="text-text-600">
              Claude lee el estado actual del sprint y guarda un resumen nuevo; este queda
              reemplazado.
            </p>
            {instructions}
          </section>
        ) : (
          <p className="text-sm text-text-600">El sprint no cambió desde este resumen.</p>
        )}
      </div>
    </Modal>
  );
}

function Changes({
  added,
  removed,
  pointsOf,
  onKey,
}: {
  added: SprintSummaryIssue[];
  removed: SprintSummaryIssue[];
  pointsOf: (key: string) => number | null;
  onKey: (key: string) => void;
}) {
  const rows = [
    ...added.map((issue) => ({ verb: 'Se sumó', issue, points: pointsOf(issue.key) })),
    // De las que salieron solo se guardó la clave y el título.
    ...removed.map((issue) => ({ verb: 'Se quitó', issue, points: null })),
  ];
  return (
    <div
      role="status"
      className="space-y-1 rounded-xl border border-text-900 bg-background-200 p-3"
    >
      <p className="font-bold">El sprint cambió desde este resumen</p>
      <ul className="list-disc pl-5">
        {rows.map(({ verb, issue, points }) => (
          <li key={issue.key} className="break-words">
            {verb} <KeyButton issueKey={issue.key} onKey={onKey} />
            {issue.title ? ` · ${issue.title}` : ''}
            {points === null ? '' : ` (${points} pts)`}.
          </li>
        ))}
      </ul>
    </div>
  );
}

function LatestSummary({ summary, links }: { summary: SprintSummary; links: KeyLinks }) {
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3>Último resumen</h3>
        <span className="text-sm text-text-600">
          {[formatSavedAt(summary.createdAt, Date.now()), summary.reportedModel]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </div>
      <MarkdownView imagesAsLinks keyLinks={links}>
        {summary.summary}
      </MarkdownView>
      <div className="grid gap-4 sm:grid-cols-2">
        <Items title="Riesgos" empty="Ninguno" items={summary.risks} links={links} />
        <Items title="Sugerencias" empty="Ninguna" items={summary.suggestions} links={links} />
      </div>
    </section>
  );
}

function Items({
  title,
  empty,
  items,
  links,
}: {
  title: string;
  empty: string;
  items: SprintSummaryItem[];
  links: KeyLinks;
}) {
  return (
    <section aria-label={title} className="min-w-0 space-y-2">
      <p className="text-sm font-bold text-text-600">{title}</p>
      {items.length === 0 ? (
        <p>{empty}</p>
      ) : (
        <ul className="space-y-2">
          {items.map((item, index) => {
            const named = new Set(splitKeys(item.detail, links.keys).map((part) => part.key));
            const rest = [...new Set(item.issueKeys)].filter((key) => !named.has(key));
            return (
              <li key={index} className="space-y-0.5 break-words">
                <p className="font-bold">{item.title}</p>
                <p className="whitespace-pre-line">
                  <KeyText text={item.detail} links={links} />
                </p>
                {rest.length > 0 && (
                  <p className="flex flex-wrap gap-x-3">
                    {rest.map((key) => (
                      <KeyButton key={key} issueKey={key} onKey={links.onKey} />
                    ))}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Instructions({ repo, sprint }: { repo: string; sprint: string }) {
  const texts = summaryTexts(repo, sprint);
  return (
    <div className="space-y-3">
      <CopyText label="Comando" text={texts.command} disabled={false} />
      <CopyText label="O, en lenguaje natural" text={texts.sentence} disabled={false} />
      <p className="text-text-600">
        ¿Todavía no registraste el servidor?{' '}
        <Link
          to="/claude"
          className="text-accent-600 hover:text-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
        >
          Conectar con Claude
        </Link>
        .
      </p>
      <Notice variant="info">
        Este resumen lo hace Claude en tu sesión y consume tu plan. Atalaya solo lo guarda.
      </Notice>
    </div>
  );
}
