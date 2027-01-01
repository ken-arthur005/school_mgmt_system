import {
  formatGhanaPhone,
  type GuardianSummary,
  possibleDuplicateSchema,
} from '@school-mgmt/shared';
import { useState } from 'react';
import { PersonButton } from '@/components/person';
import { EmptyState, ListSkeleton, Loaded } from '@/components/states';
import { Field, Input } from '@/components/ui/field';
import { ApiError } from '@/lib/api';
import { fullName } from '@/lib/labels';
import { useDebounced } from '@/lib/use-debounced';
import { cn } from '@/lib/utils';
import { guardianCopy } from '../copy';
import { useGuardianSearch } from '../hooks';

// Choosing a guardian: shared by "Add guardian" and "Add a student".

const copy = guardianCopy.link;

/** Search for a guardian on file and choose them, inside a form. */
export function GuardianFinder({
  exclude,
  onPick,
}: {
  exclude: readonly string[];
  onPick: (guardian: GuardianSummary) => void;
}) {
  const [text, setText] = useState('');
  const q = useDebounced(text.trim());
  const search = useGuardianSearch(q);
  return (
    <div className="flex flex-col gap-2">
      <Field label={copy.find}>
        {(field) => (
          <Input
            {...field}
            type="search"
            value={text}
            maxLength={100}
            placeholder={copy.findHint}
            onChange={(event) => {
              setText(event.target.value);
            }}
          />
        )}
      </Field>
      {q !== '' && (
        <Loaded query={search} skeleton={<ListSkeleton rows={2} />}>
          {({ items }) => {
            const choices = items.filter((guardian) => !exclude.includes(guardian.id));
            return choices.length === 0 ? (
              <EmptyState title={copy.none} />
            ) : (
              <ul className="max-h-64 overflow-y-auto">
                {choices.map((guardian) => (
                  <li key={guardian.id}>
                    <PersonButton
                      firstName={guardian.firstName}
                      surname={guardian.surname}
                      photoUrl={guardian.photoUrl}
                      title={fullName(guardian)}
                      detail={formatGhanaPhone(guardian.primaryPhone)}
                      onClick={() => {
                        onPick(guardian);
                      }}
                    />
                  </li>
                ))}
              </ul>
            );
          }}
        </Loaded>
      )}
    </div>
  );
}

export type GuardianKind = 'existing' | 'new';

/** Someone already on file, or a new person. */
export function GuardianTabs({
  value,
  onChange,
}: {
  value: GuardianKind;
  onChange: (kind: GuardianKind) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-1 rounded-full bg-secondary p-1">
      {(['existing', 'new'] as const).map((kind) => (
        <button
          key={kind}
          type="button"
          aria-pressed={value === kind}
          onClick={() => {
            onChange(kind);
          }}
          className={cn(
            'min-h-11 rounded-full font-semibold transition-colors',
            value === kind ? 'bg-card shadow-panel' : 'text-muted-foreground',
          )}
        >
          {copy[kind]}
        </button>
      ))}
    </div>
  );
}

/** Who already has the phone number, when that is why a save was refused. */
export function guardianMatches(error: unknown): GuardianSummary[] | undefined {
  return error instanceof ApiError && error.code === 'possible_duplicate'
    ? possibleDuplicateSchema.safeParse(error.details).data?.matches
    : undefined;
}

export function GuardianMatches({
  matches,
  onPick,
}: {
  matches: readonly GuardianSummary[];
  onPick: (guardian: GuardianSummary) => void;
}) {
  return (
    <ul>
      {matches.map((match) => (
        <li key={match.id}>
          <PersonButton
            firstName={match.firstName}
            surname={match.surname}
            photoUrl={match.photoUrl}
            title={fullName(match)}
            detail={`${copy.useThis} · ${formatGhanaPhone(match.primaryPhone)}`}
            onClick={() => {
              onPick(match);
            }}
          />
        </li>
      ))}
    </ul>
  );
}
