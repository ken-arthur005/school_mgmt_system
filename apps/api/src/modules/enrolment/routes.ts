import {
  classPlaceSchema,
  errorResponseSchema,
  idParamsSchema,
  schoolToday,
  studentCreateSchema,
  studentDetailSchema,
  studentLeftSchema,
} from '@school-mgmt/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { authOf } from '../../plugins/auth';
import type { Services } from '../../services';
import * as service from './service';

const config = { permission: 'students.enrol' } as const;
const params = idParamsSchema;
const response = {
  200: studentDetailSchema,
  400: errorResponseSchema,
  401: errorResponseSchema,
  403: errorResponseSchema,
  404: errorResponseSchema,
  409: errorResponseSchema,
};

/** Who is in the school, and in which class. */
export const enrolmentRoutes: FastifyPluginAsyncZod<{ services: Services; now: () => Date }> = (
  app,
  { services, now },
) => {
  const today = () => schoolToday(now());

  app.post('/students', { config, schema: { body: studentCreateSchema, response } }, (request) =>
    service.addStudent(services, authOf(request), request.body, now(), today()),
  );

  app.put(
    '/students/:id/class',
    { config, schema: { params, body: classPlaceSchema, response } },
    (request) =>
      service.setClass(services, authOf(request), request.params.id, request.body, today()),
  );

  app.post(
    '/students/:id/left',
    { config, schema: { params, body: studentLeftSchema, response } },
    (request) =>
      service.markAsLeft(services, authOf(request), request.params.id, request.body, today()),
  );

  app.post('/students/:id/return', { config, schema: { params, response } }, (request) =>
    service.bringBack(services, authOf(request), request.params.id, today()),
  );

  return Promise.resolve();
};
