import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import * as apply from '@/lib/sync/apply';
import * as engine from '@/lib/sync/engine';
import type { ClassListProgress, ClassListState } from '@/lib/sync/views';
import * as hooks from '../hooks';
import { ListCheck } from './list-check';

const CLASS = '0190a0a0-0000-7000-8000-000000000001';
const STUDENTS = ['0190a0a0-0000-7000-8000-000000000002', '0190a0a0-0000-7000-8000-000000000003'];

const never: ClassListState = { status: 'waiting', note: null, by: null, at: null };
const checked = { by: 'Kofi Darkwa', at: '2026-10-15T09:00:00.000Z' };

function show(
  role: 'teacher' | 'office' | null,
  state: ClassListState,
  values: Partial<ClassListProgress> = {},
) {
  vi.spyOn(hooks, 'useListRole').mockReturnValue(role);
  vi.spyOn(hooks, 'useListProgress').mockReturnValue({
    data: [
      {
        id: CLASS,
        name: 'Basic 4A',
        studentCount: 2,
        formTeacherName: 'Kofi Darkwa',
        studentIds: STUDENTS,
        state,
        ...values,
      },
    ],
    error: null,
    refetch: () => undefined,
  });
  vi.spyOn(engine, 'requestSync').mockReturnValue(undefined);
  const queue = vi.spyOn(apply, 'queueClassListCheck').mockResolvedValue(undefined);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ListCheck classId={CLASS} />
    </QueryClientProvider>,
  );
  return { queue, user: userEvent.setup() };
}
const button = (name: string) => screen.queryByRole('button', { name });
const press = (name: string) => screen.getByRole('button', { name });

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a class teacher and their list', () => {
  test('confirming sends the students on the screen', async () => {
    const { queue, user } = show('teacher', never);
    await user.click(press('This list is correct'));
    const studentsFingerprint = await apply.idFingerprint(STUDENTS);
    await waitFor(() => {
      expect(queue).toHaveBeenCalledWith(expect.anything(), CLASS, {
        result: 'confirmed',
        studentsFingerprint,
      });
    });
  });

  test('saying what is wrong needs a few words', async () => {
    const { queue, user } = show('teacher', never);
    await user.click(press('Something is wrong'));
    await user.click(press('Send to the office'));
    expect(await screen.findByText('Please say what is wrong.')).toBeInTheDocument();
    expect(queue).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText('Tell the office'), 'Ama is missing');
    await user.click(press('Send to the office'));
    await waitFor(() => {
      expect(queue.mock.calls[0]?.[2]).toMatchObject({ result: 'problem', note: 'Ama is missing' });
    });
  });

  test('confirmed: says who and when, and can still be questioned', () => {
    show('teacher', { status: 'confirmed', note: null, ...checked });
    expect(screen.getByText('Checked by Kofi Darkwa on 15/10/2026')).toBeInTheDocument();
    expect(button('This list is correct')).not.toBeInTheDocument();
    expect(button('Something is wrong')).toBeInTheDocument();
  });

  test('a problem put right without anyone joining or leaving can be closed', () => {
    show('teacher', { status: 'problem', note: 'Wrong surname', ...checked });
    expect(screen.getByText('Wrong surname')).toBeInTheDocument();
    expect(button('It is correct now')).toBeInTheDocument();
  });

  test('an empty list can’t be confirmed, only reported', () => {
    show('teacher', never, { studentCount: 0, studentIds: [] });
    expect(button('This list is correct')).not.toBeInTheDocument();
    expect(button('Something is wrong')).toBeInTheDocument();
  });
});

describe('everyone else', () => {
  test('the office sees how it stands, without buttons', () => {
    show('office', { status: 'changed', note: 'Ama is missing', ...checked });
    expect(screen.getByText('This list has changed')).toBeInTheDocument();
    expect(screen.getByText('Ama is missing')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  test('a subject teacher sees nothing about it', () => {
    show(null, never);
    expect(screen.queryByText('Is this list right?')).not.toBeInTheDocument();
  });
});
