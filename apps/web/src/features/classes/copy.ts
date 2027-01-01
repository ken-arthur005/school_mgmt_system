export const classCopy = {
  title: 'Classes',
  empty: 'You have no classes this year.',
  students: (count: number) => (count === 1 ? '1 student' : `${count} students`),
  noFormTeacher: 'No class teacher',
  mine: 'My class',
  print: 'Print list',
  listEmpty: 'No students in this class.',
  help: {
    title: 'Classes',
    lines: [
      'Open a class to see its students.',
      'You see the classes your role allows: all of them for the office.',
    ],
  },
  listHelp: {
    title: 'Class list',
    lines: [
      'Tap a student to open their profile.',
      '“Print list” prints this class on paper.',
      'Class teachers say here whether the list is right. If anyone joins or leaves the class, the list needs checking again.',
    ],
  },
  check: {
    toCheck: 'Please check your class list',
    title: {
      waiting: 'Is this list right?',
      changed: 'This list has changed',
      confirmed: 'This list is correct',
      problem: 'Something is wrong',
    },
    ask: {
      waiting: 'Check that every child in your class is here, and nobody else.',
      changed: 'Someone joined or left the class. Please check it again.',
    },
    office: {
      waiting: 'The class teacher hasn’t checked this list yet.',
      changed:
        'Someone joined or left since it was checked. The class teacher needs to look again.',
    },
    confirm: 'This list is correct',
    nowCorrect: 'It is correct now',
    wrong: 'Something is wrong',
    changeNote: 'Change what I wrote',
    by: (name: string | null, date: string) =>
      name === null ? `Checked on ${date}` : `Checked by ${name} on ${date}`,
    officeSees: 'The office can see this and will put it right.',
    saved: 'Saved. Thank you.',
    dialog: {
      title: 'What is wrong?',
      label: 'Tell the office',
      hint: 'For example: Ama Mensah is not in my class. Kofi Owusu is missing.',
      save: 'Send to the office',
    },
  },
  progress: {
    title: 'Class list checks',
    summary: (done: number, all: number) => `${done} of ${all} classes confirmed`,
    status: {
      waiting: 'Not checked yet',
      changed: 'Changed since it was checked',
      confirmed: 'Confirmed',
      problem: 'Something is wrong',
    },
    noStudents: 'No students yet',
    help: {
      title: 'Class list checks',
      lines: [
        'Each class teacher says whether their class list is right.',
        'Classes with something wrong come first. Put it right, and the teacher will check again.',
        'A class with no class teacher can’t be checked. Choose one under School setup, Teachers.',
      ],
    },
  },
};
