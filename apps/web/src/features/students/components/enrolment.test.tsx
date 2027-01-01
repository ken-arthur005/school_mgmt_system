import type { Me, StudentDetail } from '@school-mgmt/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { toast, Toaster } from 'sonner';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import * as meHooks from '@/features/me/hooks';
import * as apiModule from '@/lib/api';
import * as arrived from '@/lib/sync/arrived';
import * as engine from '@/lib/sync/engine';
import { AddStudentScreen } from './add-student-screen';
import { ClassPanel } from './class-panel';

const uuid = (n: number) => `0190a0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const BASIC_4A = uuid(41);
const JHS_3 = uuid(93);

const student = (values: Partial<StudentDetail> = {}): StudentDetail => ({
  id: uuid(1),
  admissionNumber: '2026/0100',
  surname: 'Mensah',
  firstName: 'Yaa',
  otherNames: null,
  sex: 'female',
  dateOfBirth: null,
  admittedOn: null,
  status: 'active',
  religion: null,
  ghanaCardNumber: null,
  nhisNumber: null,
  archivedAt: null,
  photoUrl: null,
  family: null,
  siblings: [],
  currentEnrolment: {
    classId: BASIC_4A,
    className: 'Basic 4A',
    academicYearName: '2026/2027',
    status: 'active',
    isBoarder: false,
  },
  ...values,
});

const watchApi = () => vi.spyOn(apiModule, 'api');
let api: ReturnType<typeof watchApi>;
beforeEach(() => {
  api = watchApi();
  // The message pop-ups use it, and jsdom doesn't have it.
  HTMLElement.prototype.setPointerCapture = () => undefined;
  vi.spyOn(arrived, 'studentArrived').mockResolvedValue(undefined);
  vi.spyOn(engine, 'requestSync').mockReturnValue(undefined);
  const row = { studentCount: 1, formTeacherName: null, isMyFormClass: false };
  vi.spyOn(meHooks, 'useClasses').mockReturnValue({
    data: {
      items: [
        { ...row, id: BASIC_4A, name: 'Basic 4A' },
        { ...row, id: JHS_3, name: 'JHS 3' },
      ],
    },
    error: null,
    refetch: () => undefined,
  });
});
afterEach(() => {
  toast.dismiss();
  vi.restoreAllMocks();
});

async function show(content: ReactNode) {
  const client = new QueryClient();
  client.setQueryData<Partial<Me>>(['me'], { roles: ['admin'] });
  const router = createRouter({
    routeTree: createRootRoute({ component: () => content }),
    history: createMemoryHistory(),
  });
  await router.load();
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
      <Toaster />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}
const sent = (call: number) => api.mock.calls[call]?.[2]?.body;

describe('adding a student', () => {
  async function fillIn() {
    const user = await show(<AddStudentScreen />);
    await user.type(screen.getAllByLabelText('First name')[0] as HTMLElement, 'Yaa');
    await user.type(screen.getAllByLabelText('Surname')[0] as HTMLElement, 'Mensah');
    await user.selectOptions(screen.getByLabelText('Sex'), 'female');
    await user.selectOptions(screen.getByLabelText('Class'), 'JHS 3');
    await user.type(screen.getAllByLabelText('First name')[1] as HTMLElement, 'Adwoa');
    await user.type(screen.getAllByLabelText('Surname')[1] as HTMLElement, 'Mensah');
    await user.type(screen.getByLabelText(/^(Main p|P)hone/), '0245550101');
    return user;
  }

  test('an empty form says what is missing and sends nothing', async () => {
    const user = await show(<AddStudentScreen />);
    await user.click(screen.getByRole('button', { name: 'Add student' }));
    expect(await screen.findByText('Please choose a class.')).toBeInTheDocument();
    expect(screen.getAllByLabelText('First name')[0]).toHaveFocus();
    expect(screen.getByText('Please choose one.')).toBeInTheDocument();
    expect(screen.getAllByText('Please fill this in.')).toHaveLength(4);
    expect(api).not.toHaveBeenCalled();
  });

  test('choosing “on file” without picking anyone asks for a guardian', async () => {
    const user = await fillIn();
    await user.click(screen.getByRole('button', { name: /on file/i }));
    await user.click(screen.getByRole('button', { name: 'Add student' }));
    expect(await screen.findByText('Please choose a parent or guardian.')).toBeInTheDocument();
    expect(api).not.toHaveBeenCalled();
  });

  test('JHS 3 ticks boarding, and the same ids are sent again after a name warning', async () => {
    api.mockRejectedValueOnce(
      new apiModule.ApiError(409, 'possible_duplicate_student', 'Already on file.', {
        matches: [
          {
            id: uuid(7),
            admissionNumber: '2024/0007',
            surname: 'Mensah',
            firstName: 'Yaa',
            otherNames: null,
            dateOfBirth: null,
            status: 'withdrawn',
            className: null,
          },
        ],
      }),
    );
    api.mockResolvedValueOnce(student());
    const user = await fillIn();
    expect(screen.getByRole('checkbox', { name: /Boards at school/ })).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Add student' }));
    expect(await screen.findByText(/Withdrawn · 2024\/0007/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'No, add a new student' }));
    await waitFor(() => {
      expect(api).toHaveBeenCalledTimes(2);
    });
    expect(sent(0)).toMatchObject({ classId: JHS_3, isBoarder: true, confirmNew: false });
    expect(sent(1)).toEqual({ ...(sent(0) as object), confirmNew: true });
  });

  test('changing the name after the warning asks the question afresh', async () => {
    api.mockRejectedValue(
      new apiModule.ApiError(409, 'possible_duplicate_student', 'Already on file.', {
        matches: [],
      }),
    );
    const user = await fillIn();
    await user.click(screen.getByRole('button', { name: 'Add student' }));
    await screen.findByRole('button', { name: 'No, add a new student' });
    await user.type(screen.getAllByLabelText('First name')[0] as HTMLElement, 'a');
    await user.click(await screen.findByRole('button', { name: 'Add student' }));
    await waitFor(() => {
      expect(api).toHaveBeenCalledTimes(2);
    });
    expect(sent(1)).toMatchObject({ firstName: 'Yaaa', confirmNew: false });
  });
});

describe('class and leaving', () => {
  test('a move can be undone, back to the old class and boarding', async () => {
    const moved = student();
    if (moved.currentEnrolment !== null) moved.currentEnrolment.className = 'JHS 3';
    api.mockResolvedValueOnce(moved).mockResolvedValueOnce(student());
    const user = await show(<ClassPanel student={student()} />);
    await user.click(screen.getByRole('button', { name: 'Change class' }));
    await user.selectOptions(screen.getByLabelText('Class'), 'JHS 3');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => {
      expect(api).toHaveBeenCalledTimes(2);
    });
    expect([sent(0), sent(1)]).toEqual([
      { classId: JHS_3, isBoarder: true },
      { classId: BASIC_4A, isBoarder: false },
    ]);
  });

  test('marking as left sends the reason and can be undone', async () => {
    api.mockResolvedValue(student());
    const user = await show(<ClassPanel student={student()} />);
    await user.click(screen.getByRole('button', { name: 'Mark as left' }));
    await user.selectOptions(screen.getByLabelText('Why did they leave?'), 'transferred');
    await user.click(screen.getByRole('button', { name: 'Mark as left' }));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => {
      expect(api.mock.calls.map(([path]) => path)).toEqual([
        `/students/${uuid(1)}/left`,
        `/students/${uuid(1)}/return`,
      ]);
    });
    expect(sent(0)).toMatchObject({ reason: 'transferred' });
  });

  test.each([
    ['withdrawn', ['Bring back']],
    ['graduated', []],
  ] as const)('a %s student offers %j', async (status, expected) => {
    await show(<ClassPanel student={student({ status })} />);
    expect(screen.queryAllByRole('button').map((button) => button.textContent)).toEqual(expected);
  });
});
