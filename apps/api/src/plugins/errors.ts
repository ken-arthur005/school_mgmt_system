/**
 * An error we expect and can explain to the user. The error handler sends `code` and `message`
 * as they are, so messages must be plain English and never contain personal data.
 */
export class ApiError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const unauthorized = () =>
  new ApiError(401, 'unauthorized', 'Please sign in again to continue.');

export const forbidden = (message = 'You do not have permission to do this.') =>
  new ApiError(403, 'forbidden', message);

export const notFound = (message = 'We could not find what you asked for.') =>
  new ApiError(404, 'not_found', message);

export const badRequest = (message: string, details?: unknown) =>
  new ApiError(400, 'validation_error', message, details);

/** The office switched this person's login off. */
export const loginOff = () =>
  new ApiError(403, 'login_off', 'Your login has been switched off. Please ask the head teacher.');

/** A login with no role left, e.g. a teacher who no longer has any classes. */
export const noRole = () =>
  new ApiError(
    403,
    'no_role',
    'You have no class or role in the app at the moment. Please ask the office.',
  );

/** Signed in with a temporary password: only choosing a new one is allowed. */
export const passwordChangeNeeded = () =>
  new ApiError(403, 'password_change_needed', 'Please choose a new password first.');

/**
 * The device was signed out remotely (a lost phone). The app wipes its local copy; signing in
 * again on that browser registers a new device.
 */
export const deviceSignedOut = () =>
  new ApiError(401, 'device_signed_out', 'This device was signed out. Please sign in again.');

/** The request didn't come from a registered device. The app registers and tries again. */
export const deviceNotRegistered = () =>
  new ApiError(401, 'device_not_registered', 'This device needs to be set up again.');
