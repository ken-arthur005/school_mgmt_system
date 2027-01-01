import type { ImportCheck, ImportJob } from '@school-mgmt/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import * as meHooks from '@/features/me/hooks';
import * as apiModule from '@/lib/api';
import * as engine from '@/lib/sync/engine';
import { ImportScreen } from './import-screen';

const ID = '0190a0a0-0000-7000-8000-000000000001';
const CLASS = '0190a0a0-0000-7000-8000-000000000002';

const draft = (values: Partial<ImportJob> = {}): ImportJob => ({
  id: ID,
  status: 'draft',
  yearName: '2026/2027',
  rowCount: 2,
  headings: ['Name', 'Sex', 'Class'],
  samples: [['MENSAH AMA', 'F', 'KG 1']],
  columns: ['fullNameSurnameFirst', 'sex', 'className'],
  classId: null,
  consentConfirmed: false,
  counts: null,
  ...values,
});
const clean = (values: Partial<ImportCheck> = {}): ImportCheck => ({
  fingerprint: 'abc',
  ready: true,
  missingColumns: [],
  unknownClasses: [],
  matchedClasses: [],
  preview: [],
  problems: [],
  leftOut: [],
  existing: [],
  students: [],
  guardians: [],
  families: [],
  toAdd: {
    students: 2,
    guardians: 1,
    boarders: 0,
    noDateOfBirth: 1,
    noAdmissionDate: 0,
    parentsWithoutPhone: 0,
    whatsappYes: 0,
    whatsappNo: 0,
    whatsappUnsaid: 2,
    classes: [{ name: 'KG 1', students: 2 }],
  },
  ...values,
});

/** A pretend server: `job` and `check` are what it has now; every change is noted. */
const server: { job: ImportJob | null; check: ImportCheck; sent: [string, unknown][] } = {
  job: null,
  check: clean(),
  sent: [],
};

beforeEach(() => {
  Object.assign(server, { job: draft(), check: clean(), sent: [] });
  window.scrollTo = () => undefined;
  vi.spyOn(engine, 'requestSync').mockReturnValue(undefined);
  vi.spyOn(meHooks, 'useClasses').mockReturnValue({
    data: {
      items: [
        { id: CLASS, name: 'KG 1', studentCount: 0, formTeacherName: null, isMyFormClass: false },
      ],
    },
    error: null,
    refetch: () => undefined,
  });
  vi.spyOn(apiModule, 'api').mockImplementation((path, _schema, options) => {
    const answer = (value: unknown) => Promise.resolve(value as never);
    if (path === '/imports/draft') return answer({ job: server.job });
    if (path.endsWith('/check')) return answer(server.check);
    server.sent.push([path, options?.body]);
    if (path.endsWith('/run')) {
      server.job = null;
      return answer(draft({ status: 'imported', counts: { added: 2, existing: 0, leftOut: 0 } }));
    }
    if (path.startsWith('/imports?')) return answer({ kind: 'job', job: server.job });
    return answer(server.job);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

async function show() {
  const router = createRouter({
    routeTree: createRootRoute({ component: ImportScreen }),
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
const button = (name: string) => screen.findByRole('button', { name });

describe('the import wizard', () => {
  test('a file with several sheets asks which, and sends it again', async () => {
    server.job = null;
    const spy = vi.mocked(apiModule.api);
    const usual = spy.getMockImplementation();
    const paths: string[] = [];
    spy.mockImplementation((path, schema, options) => {
      if (path.startsWith('/imports?')) {
        paths.push(path);
        if (!path.includes('sheet=')) {
          return Promise.resolve({ kind: 'choose_sheet', sheets: ['KG 1', 'KG 2'] } as never);
        }
        server.job = draft();
        return Promise.resolve({ kind: 'job', job: server.job } as never);
      }
      return usual?.(path, schema, options) ?? Promise.reject(new Error('No answer'));
    });
    const user = await show();
    await user.upload(
      await screen.findByLabelText('Excel or CSV file'),
      new File(['x'], 'list.xlsx'),
    );
    await user.click(await button('KG 2'));
    expect(await screen.findByText('What is in each column?')).toBeInTheDocument();
    expect(paths).toEqual(['/imports?', '/imports?sheet=1']);
  });

  test('a column means one thing: choosing it again frees the other', async () => {
    const user = await show();
    await user.selectOptions(await screen.findByLabelText('Sex'), 'className');
    await waitFor(() => {
      expect(server.sent).toEqual([
        [
          `/imports/${ID}/columns`,
          { columns: ['fullNameSurnameFirst', 'className', null], classId: null },
        ],
      ]);
    });
  });

  test('mistakes hold it at the second step until they are fixed or left out', async () => {
    server.check = clean({
      ready: false,
      problems: [{ rowNumber: 7, name: 'Ama Mensah', problems: ['The class is missing.'] }],
    });
    const user = await show();
    await user.click(await button('Next'));
    expect(await screen.findByText('The class is missing.')).toBeInTheDocument();
    expect(await button('Next')).toBeDisabled();
    server.check = clean({ leftOut: [{ rowNumber: 7, name: 'Ama Mensah', repeat: false }] });
    await user.click(await button('Leave out Ama Mensah, row 7'));
    expect(await screen.findByText('No mistakes found.')).toBeInTheDocument();
    expect(server.sent).toEqual([[`/imports/${ID}/left-out`, { rowNumbers: [7], leftOut: true }]]);
    expect(await button('Next')).toBeEnabled();
  });

  test('“same student?” has no answer to begin with and must be answered', async () => {
    const side = {
      rowNumber: 2,
      studentId: null,
      name: 'Ama Mensah',
      admissionNumber: null,
      dateOfBirth: null,
      className: 'KG 1',
    };
    const question = { key: '2:x', a: side, b: { ...side, rowNumber: null }, answer: null };
    server.check = clean({ ready: false, students: [question] });
    const user = await show();
    await user.click(await button('Next'));
    await user.click(await button('Next'));
    expect(await button('Same student')).toHaveAttribute('aria-pressed', 'false');
    expect(await button('Next')).toBeDisabled();
    server.check = clean({ students: [{ ...question, answer: 'separate' }] });
    await user.click(await button('Different students'));
    await waitFor(async () => {
      expect(await button('Next')).toBeEnabled();
    });
    expect(server.sent[0]?.[1]).toEqual({
      decisions: [{ kind: 'student', key: '2:x', answer: 'separate' }],
    });
  });

  test('the last step: consent is not ticked for anyone; then everyone is added', async () => {
    const user = await show();
    for (let step = 0; step < 3; step += 1) await user.click(await button('Next'));
    expect(await screen.findByRole('checkbox', { name: /have agreed/ })).not.toBeChecked();
    await user.click(await button('Add 2 students'));
    expect(await screen.findByText('2 students added')).toBeInTheDocument();
    expect(server.sent).toEqual([[`/imports/${ID}/run`, { fingerprint: 'abc' }]]);
  });

  test('throwing it away asks first', async () => {
    const user = await show();
    await user.click(await button('Throw this import away'));
    expect(server.sent).toEqual([]);
    await user.click(await button('Throw away'));
    await waitFor(() => {
      expect(server.sent[0]?.[0]).toBe(`/imports/${ID}/discard`);
    });
  });
});
