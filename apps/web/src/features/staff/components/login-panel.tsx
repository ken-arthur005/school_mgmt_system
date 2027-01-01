import {
  GIVEN_ROLES,
  type GivenRole,
  holdsTopRole,
  type StaffDetail,
  type StaffLogin,
  TEACHER_ROLES,
  TOP_ROLES,
} from '@school-mgmt/shared';
import { Copy, KeyRound, Power, UserRoundCheck } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Panel } from '@/components/panel';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, FormError } from '@/components/ui/field';
import { useMe } from '@/features/me/hooks';
import { errorMessage } from '@/lib/api';
import { ROLE_HINTS, ROLE_LABELS } from '@/lib/labels';
import { staffCopy } from '../copy';
import { useGiveLogin, useResetPassword, useSetRoles, useSwitchLogin } from '../hooks';

const copy = staffCopy.login;

/** The one time a temporary password is seen. */
function PasswordDialog({
  person,
  password,
  onClose,
}: {
  person: StaffDetail;
  password: string;
  onClose: () => void;
}) {
  const words = staffCopy.password;
  const copyBoth = async () => {
    try {
      await navigator.clipboard.writeText(
        `${words.email}: ${person.email ?? ''}\n${words.password}: ${password}`,
      );
      toast.success(words.copied);
    } catch {
      toast.error(words.notCopied);
    }
  };
  return (
    <Dialog
      mustClose
      onClose={onClose}
      title={words.title}
      description={words.body(person.firstName)}
    >
      <dl className="flex flex-col gap-3 rounded-lg bg-secondary p-4 text-secondary-foreground">
        <div>
          <dt className="text-sm">{words.email}</dt>
          <dd className="font-medium break-all">{person.email}</dd>
        </div>
        <div>
          <dt className="text-sm">{words.password}</dt>
          <dd className="font-mono text-2xl font-bold tracking-wide break-words select-all">
            {password}
          </dd>
        </div>
      </dl>
      <Button variant="outline" onClick={() => void copyBoth()}>
        <Copy aria-hidden />
        {words.copy}
      </Button>
      <Button size="lg" onClick={onClose}>
        {words.done}
      </Button>
    </Dialog>
  );
}

/** Tick boxes for the roles the caller may give. Used for a new login and to change one. */
function RolesDialog({
  title,
  intro,
  held,
  teacherNote,
  change,
  onSave,
  onClose,
}: {
  title: string;
  intro?: string;
  held: StaffLogin['roles'];
  teacherNote: string;
  change: { error: unknown; isPending: boolean };
  onSave: (roles: GivenRole[]) => void;
  onClose: () => void;
}) {
  const me = useMe().data;
  const [ticked, setTicked] = useState(() => GIVEN_ROLES.filter((role) => held.includes(role)));
  const mayGiveTop = me !== undefined && holdsTopRole(me.roles);
  const offered = GIVEN_ROLES.filter(
    (role) => mayGiveTop || !TOP_ROLES.some((top) => top === role),
  );
  return (
    <Dialog
      onClose={onClose}
      title={title}
      {...(intro === undefined ? {} : { description: intro })}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(ticked);
        }}
      >
        <fieldset>
          <legend className="font-medium">{copy.rolesQuestion}</legend>
          {offered.map((role) => (
            <Checkbox
              key={role}
              label={ROLE_LABELS[role]}
              hint={ROLE_HINTS[role]}
              checked={ticked.includes(role)}
              onChange={(event) => {
                setTicked(
                  event.target.checked
                    ? [...ticked, role]
                    : ticked.filter((other) => other !== role),
                );
              }}
            />
          ))}
        </fieldset>
        <p className="text-sm text-muted-foreground">{teacherNote}</p>
        <FormError message={change.error === null ? undefined : errorMessage(change.error)} />
        <Button needsInternet type="submit" size="lg" busy={change.isPending}>
          {title}
        </Button>
      </form>
    </Dialog>
  );
}

/** For the two changes that can't simply be undone: says what will happen, then asks. */
function ConfirmDialog({
  title,
  body,
  change,
  destructive = false,
  onConfirm,
  onClose,
}: {
  title: string;
  body: string;
  change: { error: unknown; isPending: boolean };
  destructive?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog onClose={onClose} title={title} description={body}>
      <FormError message={change.error === null ? undefined : errorMessage(change.error)} />
      <Button
        needsInternet
        size="lg"
        variant={destructive ? 'destructive' : 'default'}
        busy={change.isPending}
        onClick={onConfirm}
      >
        {title}
      </Button>
      <Button variant="ghost" onClick={onClose}>
        {staffCopy.cancel}
      </Button>
    </Dialog>
  );
}

function Status({ login }: { login: StaffLogin }) {
  const teaches = login.roles.some((role) => TEACHER_ROLES.some((teacher) => teacher === role));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Badge tone={login.status === 'on' ? 'good' : 'warning'}>
          {login.status === 'on' ? copy.on : copy.off}
        </Badge>
        {login.status === 'on' && login.mustChangePassword && (
          <Badge tone="gold">{copy.waiting}</Badge>
        )}
      </div>
      <div>
        <p className="text-sm text-muted-foreground">{copy.roles}</p>
        <ul className="mt-1 flex flex-wrap gap-2">
          {login.roles.map((role) => (
            <li key={role}>
              <Badge>{ROLE_LABELS[role]}</Badge>
            </li>
          ))}
        </ul>
        {teaches && <p className="mt-2 text-sm text-muted-foreground">{copy.teacherNote}</p>}
      </div>
    </div>
  );
}

type Open = 'give' | 'roles' | 'reset' | 'off';

/** Everything about one person's login, for those who manage accounts. */
export function LoginPanel({ person, login }: { person: StaffDetail; login: StaffLogin }) {
  const [open, setOpen] = useState<Open>();
  const [password, setPassword] = useState<string>();
  const give = useGiveLogin(person.id);
  const reset = useResetPassword(person.id);
  const setRoles = useSetRoles(person.id);
  const switchLogin = useSwitchLogin(person.id);
  const changes = [give, reset, setRoles, switchLogin];

  const start = (next: Open) => {
    // Forget the last attempt's problem, and any password it returned.
    for (const change of changes) change.reset();
    setOpen(next);
  };
  const close = () => {
    setOpen(undefined);
  };
  const showPassword = (result: { temporaryPassword: string }) => {
    close();
    setPassword(result.temporaryPassword);
  };

  let content: ReactNode;
  if (login.status === 'none') {
    content = (
      <>
        <p className="text-muted-foreground">
          {person.email === null ? copy.needsEmail : copy.none}
        </p>
        {person.email !== null && (
          <Button
            needsInternet
            className="self-start"
            onClick={() => {
              start('give');
            }}
          >
            <UserRoundCheck aria-hidden />
            {copy.give}
          </Button>
        )}
      </>
    );
  } else if (login.block !== null) {
    content = (
      <>
        <Status login={login} />
        <p className="text-muted-foreground">{copy.blocked[login.block]}</p>
      </>
    );
  } else {
    content = (
      <>
        <Status login={login} />
        <div className="flex flex-wrap gap-2">
          <Button
            needsInternet
            variant="outline"
            onClick={() => {
              start('roles');
            }}
          >
            {copy.changeRoles}
          </Button>
          {login.status === 'on' ? (
            <>
              <Button
                needsInternet
                variant="outline"
                onClick={() => {
                  start('reset');
                }}
              >
                <KeyRound aria-hidden />
                {copy.reset}
              </Button>
              <Button
                needsInternet
                variant="outline"
                onClick={() => {
                  start('off');
                }}
              >
                <Power aria-hidden />
                {copy.switchOff}
              </Button>
            </>
          ) : (
            <Button
              needsInternet
              busy={switchLogin.isPending}
              onClick={() => {
                switchLogin.mutate(true, {
                  onSuccess: () => toast.success(copy.switchedOn),
                  onError: (error) => toast.error(errorMessage(error)),
                });
              }}
            >
              <Power aria-hidden />
              {copy.switchOn}
            </Button>
          )}
        </div>
      </>
    );
  }

  return (
    <Panel title={copy.title}>
      <div className="flex flex-col gap-4">{content}</div>
      {open === 'give' && (
        <RolesDialog
          title={copy.give}
          intro={copy.giveIntro(person.email ?? '')}
          held={[]}
          teacherNote={copy.teacherOnly}
          change={give}
          onSave={(roles) => {
            give.mutate({ roles }, { onSuccess: showPassword });
          }}
          onClose={close}
        />
      )}
      {open === 'roles' && (
        <RolesDialog
          title={copy.changeRoles}
          held={login.roles}
          teacherNote={copy.teacherNote}
          change={setRoles}
          onSave={(roles) => {
            setRoles.mutate(
              { roles },
              {
                onSuccess: () => {
                  close();
                  toast.success(staffCopy.saved);
                },
              },
            );
          }}
          onClose={close}
        />
      )}
      {open === 'reset' && (
        <ConfirmDialog
          title={copy.reset}
          body={copy.resetBody}
          change={reset}
          onConfirm={() => {
            reset.mutate(undefined, { onSuccess: showPassword });
          }}
          onClose={close}
        />
      )}
      {open === 'off' && (
        <ConfirmDialog
          destructive
          title={copy.switchOff}
          body={copy.switchOffBody}
          change={switchLogin}
          onConfirm={() => {
            switchLogin.mutate(false, {
              onSuccess: () => {
                close();
                toast.success(copy.switchedOff);
              },
            });
          }}
          onClose={close}
        />
      )}
      {password !== undefined && (
        <PasswordDialog
          person={person}
          password={password}
          onClose={() => {
            setPassword(undefined);
            for (const change of changes) change.reset();
          }}
        />
      )}
    </Panel>
  );
}
