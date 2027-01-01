import { parseArgs } from 'node:util';

/** `--no-students`: seed the school, classes and staff only. Anything else is refused. */
export function seedOptions(args: string[] = process.argv.slice(2)): { students: boolean } {
  const { values } = parseArgs({ args, options: { 'no-students': { type: 'boolean' } } });
  return { students: values['no-students'] !== true };
}
