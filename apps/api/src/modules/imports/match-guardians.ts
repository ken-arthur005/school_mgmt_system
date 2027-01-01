import type {
  ImportDecisionAnswer,
  ImportGuardianQuestion,
  ImportGuardianSide,
} from '@school-mgmt/shared';
import { fullNameOf, type PlannedLink } from './check';
import type { ParsedGuardian, ParsedRow } from './parse-row';
import { nameKey, sameName } from './text';

export interface OnFileGuardian {
  id: string;
  surname: string;
  firstName: string;
  otherNames: string | null;
  primaryPhone: string;
  secondaryPhone: string | null;
  whatsappPhone: string;
}

type Ref = PlannedLink['guardian'];
/** One person as first met: on file, or in a row of the sheet. */
interface Person {
  ref: Ref;
  key: string;
  side: ImportGuardianSide;
}

const refOf = (rowNumber: number, slot: number) => `${String(rowNumber)}.${String(slot)}`;

/**
 * Parents who share a phone number may be one person. Every such pair is shown to the office: it
 * starts as "same" when the names match too, otherwise as "separate" (a couple sharing a phone).
 */
export function matchGuardians(
  rows: readonly ParsedRow[],
  onFile: readonly OnFileGuardian[],
  children: {
    students: readonly { id: string; name: string }[];
    phonesOf: ReadonlyMap<string, Set<string>>;
  },
  answerTo: (key: string) => ImportDecisionAnswer | null,
): {
  questions: (ImportGuardianQuestion & { rowNumber: number })[];
  added: (ParsedGuardian & { ref: string })[];
  resolve: (rowNumber: number, slot: number) => Ref;
} {
  const childrenByPhone = new Map<string, string[]>();
  for (const student of children.students) {
    for (const phone of children.phonesOf.get(student.id) ?? []) {
      childrenByPhone.set(phone, [...(childrenByPhone.get(phone) ?? []), student.name]);
    }
  }
  const byPhone = new Map<string, Person[]>();
  const remember = (person: Person, phones: readonly (string | null)[]) => {
    for (const phone of new Set(phones)) {
      if (phone === null) continue;
      const people = byPhone.get(phone) ?? [];
      if (!people.includes(person)) byPhone.set(phone, [...people, person]);
    }
  };
  for (const guardian of onFile) {
    remember(
      {
        ref: { kind: 'onFile', id: guardian.id },
        key: nameKey(guardian.surname, guardian.firstName, guardian.otherNames),
        side: {
          rowNumber: null,
          name: fullNameOf(guardian),
          phone: guardian.primaryPhone,
          children: childrenByPhone.get(guardian.primaryPhone) ?? [],
        },
      },
      [guardian.primaryPhone, guardian.whatsappPhone, guardian.secondaryPhone],
    );
  }

  const questions: (ImportGuardianQuestion & { rowNumber: number })[] = [];
  const resolved = new Map<string, Ref>();
  const added = new Map<string, ParsedGuardian & { ref: string }>();

  for (const row of rows) {
    for (const guardian of row.guardians) {
      const ref = refOf(row.rowNumber, guardian.slot);
      const key = nameKey(guardian.surname, guardian.firstName, guardian.otherNames);
      const phones = [guardian.phone, guardian.otherPhone];
      const me: Person = {
        ref: { kind: 'new', ref },
        key,
        side: {
          rowNumber: row.rowNumber,
          name: fullNameOf(guardian),
          phone: guardian.phone,
          children: [fullNameOf(row)],
        },
      };
      const near = phones.flatMap((phone) => (phone === null ? [] : (byPhone.get(phone) ?? [])));
      const namesake = near.find((person) => sameName(key, person.key));
      const other = namesake ?? near[0];
      let answer: ImportDecisionAnswer = 'separate';
      if (other !== undefined) {
        const otherRef = other.ref.kind === 'onFile' ? other.ref.id : other.ref.ref;
        const question = `${ref}:${otherRef}`;
        answer = answerTo(question) ?? (namesake === undefined ? 'separate' : 'same');
        questions.push({
          key: question,
          a: me.side,
          b: other.side,
          namesMatch: namesake !== undefined,
          answer,
          rowNumber: row.rowNumber,
        });
      }

      // Someone compared with a person who turned out to be somebody else is that somebody too.
      const same: Ref | undefined =
        answer === 'same' && other !== undefined
          ? other.ref.kind === 'new'
            ? (resolved.get(other.ref.ref) ?? other.ref)
            : other.ref
          : undefined;
      if (same === undefined) {
        resolved.set(ref, me.ref);
        added.set(ref, { ...guardian, ref });
      } else {
        resolved.set(ref, same);
        const first = same.kind === 'new' ? added.get(same.ref) : undefined;
        if (first !== undefined) {
          // One of them may have a second number the other lacks.
          first.otherPhone ??=
            phones.find((phone) => phone !== null && phone !== first.phone) ?? null;
          first.whatsappPhone ??= guardian.whatsappPhone;
        }
      }
      // Later rows are compared with the first person of each name, whatever was answered, so a
      // question keeps its key when another answer changes.
      if (namesake === undefined) remember(me, phones);
      else remember(namesake, phones);
    }
  }
  return {
    questions,
    added: [...added.values()],
    resolve: (rowNumber, slot) => {
      const ref = refOf(rowNumber, slot);
      return resolved.get(ref) ?? { kind: 'new', ref };
    },
  };
}
