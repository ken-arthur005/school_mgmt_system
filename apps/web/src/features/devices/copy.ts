export const devicesCopy = {
  title: 'Signed-in devices',
  thisDevice: 'This device',
  lastUsed: (who: string, when: string) => `Last used by ${who}, ${when}`,
  signOut: 'Sign out this device',
  confirmTitle: 'Sign out this device?',
  confirm:
    'It will be signed out the next time it connects, and everything saved on it will be removed. Changes it has not sent yet will be lost. This cannot be undone.',
  confirmButton: 'Yes, sign it out',
  cancel: 'Keep it signed in',
  done: 'Device signed out',
  empty: 'No devices are signed in.',
  offline: 'This list needs the internet. Connect, then try again.',
  help: {
    title: 'Signed-in devices',
    lines: [
      'Every phone or computer signed in to the school app, with a short code like D3.',
      'If a phone is lost or stolen, sign it out here. Everything saved on it is removed the next time it connects.',
      'You can sign out devices you use. The head teacher can sign out any device.',
    ],
  },
};
