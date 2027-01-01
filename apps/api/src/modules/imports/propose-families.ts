import type { ImportDecisionAnswer, ImportFamilyQuestion } from '@school-mgmt/shared';
import { squash } from './text';

export interface FamilyChild {
  /** Set for a child in the sheet; `studentId` for one already on file. */
  rowNumber: number | null;
  studentId: string | null;
  familyId: string | null;
  name: string;
  surname: string;
  className: string | null;
  /** Ids of their parents, new or on file. */
  parents: readonly string[];
}

interface Accepted {
  familyId: string | null;
  surname: string;
  rowNumbers: number[];
  studentIds: string[];
}

const refOf = (child: FamilyChild) => child.studentId ?? String(child.rowNumber);

/** Children who share a parent and a surname are probably brothers and sisters. */
export function proposeFamilies(
  children: readonly FamilyChild[],
  answerTo: (key: string) => ImportDecisionAnswer | null,
): { questions: ImportFamilyQuestion[]; accepted: Accepted[] } {
  // Groups grow as children turn out to share a parent: a child's two parents join two groups.
  const groups = new Map<string, FamilyChild[]>();
  for (const child of children) {
    const keys = child.parents.map((parent) => `${parent} ${squash(child.surname)}`);
    const joined = new Set([...keys.flatMap((key) => groups.get(key) ?? []), child]);
    const all = [...joined];
    for (const member of all) {
      for (const parent of member.parents) {
        groups.set(`${parent} ${squash(member.surname)}`, all);
      }
    }
  }

  const questions: ImportFamilyQuestion[] = [];
  const accepted: Accepted[] = [];
  for (const group of new Set(groups.values())) {
    const familyIds = new Set(group.flatMap((child) => child.familyId ?? []));
    const [familyId = null] = familyIds;
    // Families already on file are never joined together or taken from one another.
    const members = group.filter((child) => child.familyId === null || child.familyId === familyId);
    const first = members[0];
    if (first === undefined || members.length < 2) continue;
    if (!members.some((child) => child.rowNumber !== null)) continue;

    const key = members.map(refOf).join(',');
    const answer = answerTo(key) ?? 'same';
    questions.push({
      key,
      name: `${first.surname} family`,
      children: members.map((child) => ({
        name: child.name,
        className: child.className,
        onFile: child.studentId !== null,
      })),
      answer,
    });
    if (answer === 'same') {
      accepted.push({
        familyId,
        surname: first.surname,
        rowNumbers: members.flatMap((child) => child.rowNumber ?? []),
        studentIds: members.flatMap((child) =>
          child.studentId !== null && child.familyId === null ? [child.studentId] : [],
        ),
      });
    }
  }
  return { questions, accepted };
}
