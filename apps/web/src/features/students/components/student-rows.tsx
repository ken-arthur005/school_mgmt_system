import type { StudentSummary } from '@school-mgmt/shared';
import { PersonLink } from '@/components/person';
import { fullName, STATUS_LABELS } from '@/lib/labels';

export function StudentRows({ students }: { students: readonly StudentSummary[] }) {
  return (
    <ul className="flex flex-col">
      {students.map((student) => (
        <li key={student.id} className="print:break-inside-avoid">
          <PersonLink
            to="/students/$studentId"
            params={{ studentId: student.id }}
            firstName={student.firstName}
            surname={student.surname}
            photoUrl={student.photoUrl}
            title={fullName(student)}
            // In the line below the name, not a badge beside it: on a phone a badge cuts the name.
            detail={[
              student.status !== 'active' && STATUS_LABELS[student.status],
              student.className,
              student.admissionNumber,
            ]
              .filter(Boolean)
              .join(' · ')}
          />
        </li>
      ))}
    </ul>
  );
}
