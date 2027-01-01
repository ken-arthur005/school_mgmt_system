import type { SetupClassesResponse, Year } from '@school-mgmt/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import * as apiModule from '@/lib/api';
import * as engine from '@/lib/sync/engine';
import { ClassesSetupScreen, nextLetter } from './classes-setup-screen';
import { moved } from './levels-screen';
import { TermDialog } from './year-screen';
import { nextYearName, YearDialog } from './years-screen';

const uuid = (n: number) => `0190a0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;

const year = (state: Year['state']): Year => ({
  id: uuid(1),
  name: '2026/2027',
  startsOn: '2026-09-07',
  endsOn: '2027-07-23',
  state,
  classCount: 2,
  terms: [],
});

const classes = (state: Year['state']): SetupClassesResponse => {
  const row = { formTeacherName: null, subjectCount: 1, subjectsWithoutTeacher: 1 };
  return {
    year: { id: uuid(1), name: '2026/2027', state },
    levels: [
      {
        id: uuid(2),
        name: 'Basic 4',
        subjectIds: [uuid(9)],
        classes: [
          { ...row, id: uuid(3), name: 'Basic 4A', stream: 'A', studentCount: 35 },
          { ...row, id: uuid(4), name: 'Basic 4B', stream: 'B', studentCount: 0 },
        ],
      },
      { id: uuid(5), name: 'JHS 3', subjectIds: [], classes: [] },
    ],
  };
};

const watchApi = () => vi.spyOn(apiModule, 'api');
let api: ReturnType<typeof watchApi>;
beforeEach(() => {
  api = watchApi();
  vi.spyOn(engine, 'requestSync').mockReturnValue(undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const changes = () => api.mock.calls.filter(([, , options]) => options?.method !== undefined);

async function show(content: ReactNode) {
  const router = createRouter({
    routeTree: createRootRoute({ component: () => content }),
    history: createMemoryHistory(),
  });
  await router.load();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

describe('suggestions', () => {
  test.each([
    [[], ''],
    [[{ name: '2026/2027' }, { name: '2025/2026' }], '2027/2028'],
  ])('after %j the next year is called %j', (years, expected) => {
    expect(nextYearName(years)).toBe(expected);
  });

  test.each([
    [[], ''],
    [['A'], 'B'],
    [['A', 'C'], 'B'],
    [[null], 'A'],
  ])('with classes %j the next letter is %j', (streams, expected) => {
    expect(nextLetter(streams.map((stream) => ({ stream })))).toBe(expected);
  });

  test.each([
    [2, -1, ['a', 'c', 'b']],
    [0, 1, ['b', 'a', 'c']],
  ] as const)('moving place %i by %i', (index, by, expected) => {
    expect(moved(['a', 'b', 'c'], index, by)).toEqual(expected);
  });
});

describe('years and terms', () => {
  test('dates are checked before anything is sent', async () => {
    const user = await show(<YearDialog suggestedName="2027/2028" onClose={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findAllByText('Please choose a date.')).toHaveLength(2);
    expect(api).not.toHaveBeenCalled();
  });

  test('saving again after a lost connection sends the same year, not a second one', async () => {
    api.mockRejectedValue(new apiModule.OfflineError());
    const user = await show(<YearDialog suggestedName="2027/2028" onClose={vi.fn()} />);
    await user.type(screen.getByLabelText('First day'), '2027-09-06');
    await user.type(screen.getByLabelText('Last day'), '2028-07-21');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText(/can’t reach the school server/);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(changes()).toHaveLength(2);
    });
    const [first, second] = changes().map(([, , options]) => options?.body);
    expect(first).toMatchObject({ name: '2027/2028', startsOn: '2027-09-06' });
    expect(second).toEqual(first);
  });

  test('empty break dates are sent as no break', async () => {
    api.mockResolvedValue({ items: [] });
    const onClose = vi.fn();
    const user = await show(
      <TermDialog yearId={uuid(1)} number={1} term={undefined} onClose={onClose} />,
    );
    await user.type(screen.getByLabelText('First day'), '2026-09-07');
    await user.type(screen.getByLabelText('Last day'), '2026-12-17');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
    expect(changes()[0]?.[2]?.body).toEqual({
      startsOn: '2026-09-07',
      endsOn: '2026-12-17',
      midTermBreakStartsOn: null,
      midTermBreakEndsOn: null,
    });
  });
});

describe('classes', () => {
  const open = async (state: Year['state']) => {
    api.mockImplementation((path) =>
      Promise.resolve(path === '/setup/years' ? { items: [year(state)] } : classes(state)),
    );
    const user = await show(<ClassesSetupScreen yearId={undefined} onYear={vi.fn()} />);
    await screen.findByText('Basic 4A');
    return user;
  };

  test('only a class with no students can be removed', async () => {
    await open('current');
    expect(screen.queryByRole('button', { name: 'Remove Basic 4A' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove Basic 4B' })).toBeEnabled();
  });

  test('a new class is offered the next letter; an emptied letter means no letter', async () => {
    const user = await open('current');
    await user.click(screen.getByRole('button', { name: 'Add a class to Basic 4' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByLabelText('Letter')).toHaveValue('C');
    await user.clear(dialog.getByLabelText('Letter'));
    await user.click(dialog.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(changes()).toHaveLength(1);
    });
    expect(changes()[0]?.[2]?.body).toMatchObject({
      academicYearId: uuid(1),
      levelId: uuid(2),
      stream: null,
    });
  });

  test('a finished year can only be looked at', async () => {
    await open('past');
    expect(screen.getByText(/This year is over/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add|Change|Remove/ })).not.toBeInTheDocument();
  });
});
