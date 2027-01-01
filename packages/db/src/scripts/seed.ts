import { createDb } from '../client';
import { assertNotProduction, loadDbEnv } from '../env';
import { seedDatabase } from '../seed';
import { seedOptions } from './options';
import { summariseSeed } from './summary';

const env = loadDbEnv();
assertNotProduction(env);
const options = seedOptions();

const { db, close } = createDb(env.DATABASE_URL, { max: 1 });
try {
  const data = await seedDatabase(db, options);
  console.log(summariseSeed(data));
} finally {
  await close();
}
