import {
  doneSchema,
  type PasswordChange,
  PASSWORD_MIN,
  passwordChangeSchema,
} from '@school-mgmt/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, FormError, Input } from '@/components/ui/field';
import { meQuery } from '@/features/me/hooks';
import { api, errorMessage } from '@/lib/api';
import { signInAgain, signOut } from '@/lib/auth/supabase';
import { payloadResolver } from '@/lib/form-resolver';
import { stopSync } from '@/lib/sync/engine';
import { authCopy } from '../copy';

const copy = authCopy.choose;

interface Values extends PasswordChange {
  repeat: string;
}
const toChange = ({ currentPassword, newPassword }: Values): PasswordChange => ({
  currentPassword,
  newPassword,
});

/** Stands in front of the whole app until a temporary password has been replaced. */
export function ChoosePasswordScreen() {
  const queryClient = useQueryClient();
  const [show, setShow] = useState(false);
  const [problem, setProblem] = useState<string>();
  const { register, handleSubmit, setError, formState } = useForm<Values>({
    defaultValues: { currentPassword: '', newPassword: '', repeat: '' },
    resolver: payloadResolver(passwordChangeSchema, toChange),
  });
  const { errors } = formState;

  // The password may have been reset while the app was open: nothing syncs until it is changed.
  useEffect(() => {
    stopSync();
  }, []);

  const submit = handleSubmit(async (values) => {
    setProblem(undefined);
    if (values.newPassword !== values.repeat) {
      setError('repeat', { message: copy.different }, { shouldFocus: true });
      return;
    }
    try {
      await api('/me/password', doneSchema, { method: 'POST', body: toChange(values) });
    } catch (error) {
      setProblem(errorMessage(error));
      return;
    }
    toast.success(copy.saved);
    // Saved, but the new sign-in didn't work (the internet dropped): the sign-in screen takes over.
    if (!(await signInAgain(values.newPassword))) {
      await signOut();
      return;
    }
    await queryClient.invalidateQueries({ queryKey: meQuery.queryKey });
  });

  const type = show ? 'text' : 'password';
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-4 py-8">
      <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-4">
        <div>
          <h1 className="text-3xl font-bold">{copy.title}</h1>
          <p className="mt-1 text-muted-foreground">{copy.intro}</p>
        </div>
        <Field label={copy.current} hint={copy.currentHint} error={errors.currentPassword?.message}>
          {(field) => (
            <Input
              {...field}
              {...register('currentPassword')}
              type={type}
              autoComplete="current-password"
              autoCapitalize="none"
            />
          )}
        </Field>
        <Field
          label={copy.next}
          hint={copy.nextHint(PASSWORD_MIN)}
          error={errors.newPassword?.message}
        >
          {(field) => (
            <Input
              {...field}
              {...register('newPassword')}
              type={type}
              autoComplete="new-password"
              autoCapitalize="none"
            />
          )}
        </Field>
        <Field label={copy.repeat} error={errors.repeat?.message}>
          {(field) => (
            <Input
              {...field}
              {...register('repeat')}
              type={type}
              autoComplete="new-password"
              autoCapitalize="none"
            />
          )}
        </Field>
        <Checkbox
          label={authCopy.showPassword}
          checked={show}
          onChange={(event) => {
            setShow(event.target.checked);
          }}
        />
        <FormError message={problem} />
        <Button needsInternet type="submit" size="lg" busy={formState.isSubmitting}>
          {copy.submit}
        </Button>
        <Button variant="ghost" onClick={() => void signOut()}>
          {copy.signOut}
        </Button>
      </form>
    </main>
  );
}
