import { useState, type FormEvent, type ReactNode } from 'react';
import { WARNING_ASSIGNEES_UNAVAILABLE, type SprintMapDestination } from '@atalaya/contracts';
import { describeApiError } from '../../../api/errorMessages';
import { Button } from '../../../components/Button';
import { ChangePreviewDialog } from '../../../components/ChangePreviewDialog';
import { ErrorBox } from '../../../components/ErrorBox';
import { Modal } from '../../../components/Modal';
import { Notice } from '../../../components/Notice';
import { Spinner } from '../../../components/Spinner';
import type { RepoRef } from '../api';
import { warningText } from '../format';
import { Dropdown } from './Dropdown';
import { assigneeOptions, FormActions, TextField, useEditOptions } from './fields';
import type { Editing } from './useEditing';

function submit(run: () => void) {
  return (event: FormEvent) => {
    event.preventDefault();
    run();
  };
}

function NewStory({ repo, editing }: { repo: RepoRef; editing: Editing }) {
  const options = useEditOptions(repo);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [points, setPoints] = useState('');
  const [assignee, setAssignee] = useState('');
  const [epic, setEpic] = useState('');
  const [destination, setDestination] = useState<SprintMapDestination | null>(null);
  const data = options.data;
  const target = destination ?? (data?.activeSprint ? 'current' : 'backlog');

  return (
    <form
      className="space-y-4"
      onSubmit={submit(
        () =>
          void editing.propose({
            type: 'create',
            title: title.trim(),
            ...(description.trim() ? { description } : {}),
            ...(points.trim() ? { points: Number(points) } : {}),
            ...(assignee ? { assigneeId: assignee } : {}),
            ...(epic ? { epicKey: epic } : {}),
            destination: target,
          }),
      )}
    >
      {options.loading && !data && <Spinner label="Leyendo las opciones de Jira…" />}
      {options.error && (
        <ErrorBox title="No se pudieron leer las opciones">
          {describeApiError(options.error)}
        </ErrorBox>
      )}
      {data?.warnings.map((code) => (
        <Notice key={code} variant="info">
          {warningText(code)}
        </Notice>
      ))}
      <TextField label="Título" value={title} onChange={setTitle} required maxLength={255} />
      <TextField
        label="Descripción"
        value={description}
        onChange={setDescription}
        multiline
        maxLength={32000}
      />
      <TextField label="Puntos" value={points} onChange={setPoints} number />
      <Dropdown
        label="Responsable"
        value={assignee}
        options={assigneeOptions(data?.assignees ?? [])}
        onChange={setAssignee}
      />
      <Dropdown
        label="Épica"
        value={epic}
        options={[
          { value: '', label: 'Sin épica' },
          ...(data?.epics ?? []).map(({ key, title: name }) => ({
            value: key,
            label: `${key} · ${name}`,
          })),
        ]}
        onChange={setEpic}
      />
      <Dropdown
        label="Dónde"
        value={target}
        options={[
          ...(data?.activeSprint
            ? [{ value: 'current', label: `Sprint actual (${data.activeSprint.name})` }]
            : []),
          ...(data?.nextSprint
            ? [{ value: 'next', label: `Sprint siguiente (${data.nextSprint.name})` }]
            : []),
          { value: 'backlog', label: 'Backlog' },
        ]}
        onChange={(value) => setDestination(value as SprintMapDestination)}
      />
      <FormActions
        editing={editing}
        disabled={!title.trim() || options.loading}
        onCancel={editing.closeForm}
      />
    </form>
  );
}

function Assign({
  repo,
  editing,
  storyKey,
  current,
}: {
  repo: RepoRef;
  editing: Editing;
  storyKey: string;
  current: StoryChoice['assignee'];
}) {
  const options = useEditOptions(repo);
  const initial = current?.id ?? '';
  const [assignee, setAssignee] = useState(initial);
  const data = options.data;
  return (
    <form
      className="space-y-4"
      onSubmit={submit(
        () =>
          void editing.propose({
            type: 'update',
            key: storyKey,
            changes: { assigneeId: assignee || null },
          }),
      )}
    >
      {options.loading && !data && <Spinner label="Leyendo las personas de Jira…" />}
      {options.error && (
        <ErrorBox title="No se pudieron leer las personas">
          {describeApiError(options.error)}
        </ErrorBox>
      )}
      {data?.warnings.includes(WARNING_ASSIGNEES_UNAVAILABLE) && (
        <Notice variant="info">{warningText(WARNING_ASSIGNEES_UNAVAILABLE)}</Notice>
      )}
      <Dropdown
        label="Responsable"
        value={assignee}
        options={assigneeOptions(data?.assignees ?? [], current)}
        onChange={setAssignee}
      />
      <FormActions
        editing={editing}
        disabled={!data || assignee === initial}
        onCancel={editing.closeForm}
      />
    </form>
  );
}

/** Una historia que se puede elegir como la otra punta del bloqueo. */
export interface StoryChoice {
  key: string;
  title: string | null;
  assignee: { id: string; name: string } | null;
}

function AddBlock({
  editing,
  storyKey,
  stories,
}: {
  editing: Editing;
  storyKey: string;
  stories: StoryChoice[];
}) {
  const [direction, setDirection] = useState('blocks');
  const [other, setOther] = useState('');
  const valid = other !== '' && other !== storyKey;
  return (
    <form
      className="space-y-4"
      onSubmit={submit(() => {
        if (!valid) return;
        const [from, to] = direction === 'blocks' ? [storyKey, other] : [other, storyKey];
        void editing.propose({ type: 'add_link', from, to });
      })}
    >
      <Dropdown
        label="Relación"
        value={direction}
        options={[
          { value: 'blocks', label: `${storyKey} bloquea a` },
          { value: 'blockedBy', label: `${storyKey} está bloqueada por` },
        ]}
        onChange={setDirection}
      />
      <Dropdown
        label="Otra historia"
        value={other}
        placeholder="Elegir una historia…"
        searchable
        options={stories
          .filter(({ key }) => key !== storyKey)
          .map(({ key, title }) => ({ value: key, label: key, hint: title }))}
        // Una historia de fuera del sprint se elige escribiendo su clave entera.
        customOption={(query) => {
          const key = query.trim().toUpperCase();
          return /^[A-Z][A-Z0-9_]*-[1-9]\d{0,9}$/.test(key) && key !== storyKey
            ? { value: key, label: key }
            : null;
        }}
        onChange={setOther}
      />
      <FormActions editing={editing} disabled={!valid} onCancel={editing.closeForm} />
    </form>
  );
}

/** Todos los diálogos de la edición: formularios, aviso de ciclo y vista previa. */
export function EditDialogs({
  repo,
  editing,
  stories,
}: {
  repo: RepoRef;
  editing: Editing;
  stories: StoryChoice[];
}) {
  const { form, cycle, changeId } = editing;
  let content: { title: string; body: ReactNode } | null = null;
  if (form?.kind === 'create') {
    content = { title: 'Nueva historia', body: <NewStory repo={repo} editing={editing} /> };
  } else if (form?.kind === 'assign') {
    content = {
      title: `Responsable de ${form.key}`,
      body: (
        <Assign
          repo={repo}
          editing={editing}
          storyKey={form.key}
          current={stories.find(({ key }) => key === form.key)?.assignee ?? null}
        />
      ),
    };
  } else if (form?.kind === 'block') {
    content = {
      title: `Agregar bloqueo a ${form.key}`,
      body: <AddBlock editing={editing} storyKey={form.key} stories={stories} />,
    };
  }
  return (
    <>
      {content && (
        <Modal open title={content.title} onClose={editing.closeForm}>
          {content.body}
        </Modal>
      )}
      {cycle && (
        <Modal open title="Se formaría un ciclo" onClose={editing.dismissCycle}>
          <div className="space-y-4">
            <p className="break-words">{cycle.message}</p>
            <p className="text-text-600">Las historias de un ciclo se esperan entre sí.</p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button size="medium" variant="ghost" onClick={editing.dismissCycle}>
                Cancelar
              </Button>
              <Button size="medium" onClick={() => void editing.propose(cycle.action, true)}>
                Continuar a la vista previa
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {changeId !== null && (
        <ChangePreviewDialog
          changeId={changeId}
          onClose={editing.closePreview}
          onChanged={editing.changed}
        />
      )}
    </>
  );
}
