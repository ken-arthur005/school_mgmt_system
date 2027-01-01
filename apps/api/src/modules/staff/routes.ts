import {
  errorResponseSchema,
  idParamsSchema,
  schoolToday,
  staffCreateSchema,
  staffDetailSchema,
  staffEditSchema,
  staffListResponseSchema,
  staffRolesSchema,
  temporaryPasswordSchema,
} from '@school-mgmt/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { authOf } from '../../plugins/auth';
import type { Services } from '../../services';
import * as service from './service';

const errors = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  403: errorResponseSchema,
  404: errorResponseSchema,
  409: errorResponseSchema,
};

const read = { permission: 'staff.read' } as const;
const manage = { permission: 'accounts.manage' } as const;
const params = idParamsSchema;
const detail = { 200: staffDetailSchema, ...errors };
const withPassword = { 200: temporaryPasswordSchema, ...errors };

export const staffRoutes: FastifyPluginAsyncZod<{ services: Services; now: () => Date }> = (
  app,
  { services, now },
) => {
  app.get(
    '/staff',
    { config: read, schema: { response: { 200: staffListResponseSchema, ...errors } } },
    (request) => service.listStaff(services, authOf(request)),
  );

  app.get('/staff/:id', { config: read, schema: { params, response: detail } }, (request) =>
    service.getStaff(services, authOf(request), request.params.id),
  );

  app.post(
    '/staff',
    { config: manage, schema: { body: staffCreateSchema, response: detail } },
    (request) => service.createStaff(services, authOf(request), request.body),
  );

  app.patch(
    '/staff/:id',
    { config: manage, schema: { params, body: staffEditSchema, response: detail } },
    (request) => service.editStaff(services, authOf(request), request.params.id, request.body),
  );

  // Logins. Answers that carry a temporary password must never be kept by a browser or proxy.
  app.post(
    '/staff/:id/login',
    { config: manage, schema: { params, body: staffRolesSchema, response: withPassword } },
    (request, reply) => {
      void reply.header('cache-control', 'no-store');
      const { id } = request.params;
      return service.giveLogin(services, authOf(request), id, request.body, schoolToday(now()));
    },
  );

  app.post(
    '/staff/:id/login/reset-password',
    { config: manage, schema: { params, response: withPassword } },
    (request, reply) => {
      void reply.header('cache-control', 'no-store');
      return service.resetPassword(services, authOf(request), request.params.id);
    },
  );

  app.put(
    '/staff/:id/login/roles',
    { config: manage, schema: { params, body: staffRolesSchema, response: detail } },
    (request) => service.setRoles(services, authOf(request), request.params.id, request.body),
  );

  app.post(
    '/staff/:id/login/off',
    { config: manage, schema: { params, response: detail } },
    (request) => service.switchLogin(services, authOf(request), request.params.id, false, now()),
  );

  app.post(
    '/staff/:id/login/on',
    { config: manage, schema: { params, response: detail } },
    (request) => service.switchLogin(services, authOf(request), request.params.id, true, now()),
  );

  return Promise.resolve();
};
