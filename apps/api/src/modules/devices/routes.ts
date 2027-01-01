import {
  deviceListResponseSchema,
  deviceRegisterSchema,
  deviceSchema,
  errorResponseSchema,
  idParamsSchema,
} from '@school-mgmt/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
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

export const deviceRoutes: FastifyPluginAsyncZod<{ services: Services; now: () => Date }> = (
  app,
  { services, now },
) => {
  // The one signed-in route that works without a registered device: it registers one.
  app.post(
    '/devices',
    {
      config: { permission: 'profile.use', deviceOptional: true, beforePasswordChange: true },
      schema: { body: deviceRegisterSchema, response: { 200: deviceSchema, ...errors } },
    },
    (request) => service.registerDevice(services, authOf(request), request.body, now()),
  );

  app.get(
    '/devices',
    {
      config: { permission: 'profile.use' },
      schema: { response: { 200: deviceListResponseSchema, ...errors } },
    },
    (request) => service.listDevices(services, authOf(request)),
  );

  app.post(
    '/devices/:id/sign-out',
    {
      config: { permission: 'profile.use' },
      schema: {
        params: idParamsSchema,
        response: { 200: z.object({ ok: z.literal(true) }), ...errors },
      },
    },
    async (request) => {
      await service.signOutDevice(services, authOf(request), request.params.id, now());
      return { ok: true as const };
    },
  );

  return Promise.resolve();
};
