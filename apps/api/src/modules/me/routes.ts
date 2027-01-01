import {
  classListResponseSchema,
  doneSchema,
  errorResponseSchema,
  homeSummarySchema,
  meSchema,
  passwordChangeSchema,
} from '@school-mgmt/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { authOf } from '../../plugins/auth';
import type { Services } from '../../services';
import { changePassword } from '../staff/passwords';
import * as service from './service';

const errors = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  403: errorResponseSchema,
  404: errorResponseSchema,
};

export const meRoutes: FastifyPluginAsyncZod<{ services: Services }> = (app, { services }) => {
  app.get(
    '/me',
    {
      config: { permission: 'profile.use', beforePasswordChange: true },
      schema: { response: { 200: meSchema, ...errors } },
    },
    (request) => service.getMe(services, authOf(request)),
  );

  app.post(
    '/me/password',
    {
      config: { permission: 'profile.use', beforePasswordChange: true },
      schema: { body: passwordChangeSchema, response: { 200: doneSchema, ...errors } },
    },
    async (request) => {
      await changePassword(services, authOf(request), request.body);
      return { ok: true as const };
    },
  );

  app.get(
    '/home/summary',
    {
      config: { permission: 'profile.use' },
      schema: { response: { 200: homeSummarySchema, ...errors } },
    },
    (request) => service.getHomeSummary(services, authOf(request)),
  );

  app.get(
    '/classes',
    {
      config: { permission: 'students.read' },
      schema: { response: { 200: classListResponseSchema, ...errors } },
    },
    (request) => service.listClasses(services, authOf(request)),
  );

  return Promise.resolve();
};
