import type { Me, StaffDetail, StaffLogin, StaffRole } from '@school-mgmt/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import * as apiModule from '@/lib/api';
import * as engine from '@/lib/sync/engine';
import { LoginPanel } from './login-panel';

const id = '0190a0a0-0000-7000-8000-000000000001';

const caller = (roles: StaffRole[]): Me => ({
  userId: id,
  displayName: 'Test Person',
  mustChangePassword: false,
  school: { name: 'Test School', shortName: 'Test' },
  roles,
  staffId: null,
  jobTitle: null,
  photoUrl: null,
  academicYearName: null,
  formClasses: [],
  taughtClasses: [],
});

const person = (login: Partial<StaffLogin>, email: string | null = 'esi@school.test') => {
  const full: StaffLogin = {
    status: 'on',
    roles: ['admin'],
    mustChangePassword: false,
    block: null,
    ...login,
  };
  const detail: StaffDetail = {
    id,
    surname: 'Quaye',
    firstName: 'Esi',
    otherNames: null,
    jobTitle: 'Teacher',
    employmentType: 'full_time',
    phone: null,
    email,
    photoUrl: null,
    login: full,
  };
  return { person: detail, login: full };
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

function show(props: ReturnType<typeof person>, roles: StaffRole[] = ['head']) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(['me'], caller(roles));
  render(
    <QueryClientProvider client={client}>
      <LoginPanel {...props} />
    </QueryClientProvider>,
  );
  return { user: userEvent.setup(), client };
}

const button = (name: string) => screen.queryByRole('button', { name });

describe('who can do what', () => {
  test('no email: says to add one, and offers no login', () => {
    show(person({ status: 'none', roles: [] }, null));
    expect(screen.getByText(/Add their email address first/)).toBeInTheDocument();
    expect(button('Give a login')).toBeNull();
  });

  test.each([
    ['self', /your own login/],
    ['top_role', /Only the proprietress/],
  ] as const)('blocked (%s): explains why and shows no buttons', (block, reason) => {
    show(person({ block }));
    expect(screen.getByText(reason)).toBeInTheDocument();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  test('a login that is off can be switched on, not reset', () => {
    show(person({ status: 'off' }));
    expect(button('Switch login on')).not.toBeNull();
    expect(button('Reset password')).toBeNull();
  });

  test.each<[StaffRole, boolean]>([
    ['head', false],
    ['owner', true],
    ['system_admin', true],
  ])('a caller who is %s is offered the top roles: %s', async (role, offered) => {
    const { user } = show(person({ status: 'none', roles: [] }), [role]);
    await user.click(screen.getByRole('button', { name: 'Give a login' }));
    expect(screen.getByRole('checkbox', { name: /Bursar/ })).toBeInTheDocument();
    for (const top of [/Proprietress/, /System administrator/]) {
      expect(screen.queryByRole('checkbox', { name: top }) !== null).toBe(offered);
    }
    // Teacher roles come from the classes.
    expect(screen.queryByRole('checkbox', { name: /teacher$/i })).toBeNull();
  });
});

describe('the temporary password', () => {
  test('is shown once, and not kept with the loaded data', async () => {
    const before = person({ status: 'none', roles: [] });
    api.mockResolvedValue({ staff: person({}).person, temporaryPassword: 'h7km-3wpq-x9rt' });
    const { user, client } = show(before);
    await user.click(screen.getByRole('button', { name: 'Give a login' }));
    await user.click(screen.getByRole('checkbox', { name: /Front office/ }));
    await user.click(screen.getByRole('button', { name: 'Give a login' }));

    expect(await screen.findByText('h7km-3wpq-x9rt')).toBeInTheDocument();
    expect(api).toHaveBeenCalledWith(`/staff/${id}/login`, expect.anything(), {
      method: 'POST',
      body: { roles: ['admin'] },
    });
    const cached = client.getQueryCache().getAll();
    expect(JSON.stringify(cached.map((query) => query.state.data))).not.toContain('h7km');

    await user.click(screen.getByRole('button', { name: 'I have given it to them' }));
    await waitFor(() => {
      expect(screen.queryByText('h7km-3wpq-x9rt')).toBeNull();
    });
  });

  test('a reset asks first', async () => {
    api.mockResolvedValue({ staff: person({}).person, temporaryPassword: 'aaaa-bbbb-cccc' });
    const { user } = show(person({}));
    await user.click(screen.getByRole('button', { name: 'Reset password' }));
    expect(screen.getByText(/old password stops working/)).toBeInTheDocument();
    expect(api).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Reset password' }));
    expect(await screen.findByText('aaaa-bbbb-cccc')).toBeInTheDocument();
  });
});

test('changing roles sends only the ones given by hand', async () => {
  api.mockResolvedValue(person({}).person);
  const { user } = show(person({ roles: ['admin', 'class_teacher'] }));
  await user.click(screen.getByRole('button', { name: 'Change roles' }));
  expect(screen.getByRole('checkbox', { name: /Front office/ })).toBeChecked();
  await user.click(screen.getByRole('checkbox', { name: /Housemaster/ }));
  await user.click(screen.getByRole('button', { name: 'Change roles' }));
  await waitFor(() => {
    expect(api).toHaveBeenCalledWith(`/staff/${id}/login/roles`, expect.anything(), {
      method: 'PUT',
      body: { roles: ['admin', 'housemaster'] },
    });
  });
});
