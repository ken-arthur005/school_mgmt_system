import {
  errorResponseSchema,
  syncIdsRequestSchema,
  syncIdsResponseSchema,
  syncPullRequestSchema,
  syncPullResponseSchema,
  syncRowsRequestSchema,
  syncRowsResponseSchema,
  syncUploadRequestSchema,
  syncUploadResponseSchema,
} from '@school-mgmt/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { authOf } from '../../plugins/auth';
import type { Services } from '../../services';
import * as service from './service';

const errors = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  403: errorResponseSchema,
};

/**
 * Offline sync. Every signed-in user may call these: what each one returns or accepts is limited
 * by the caller's permissions in the service (the same reaches as every other route).
 */
export const syncRoutes: FastifyPluginAsyncZod<{ services: Services }> = (app, { services }) => {
  app.post(
    '/sync/pull',
    {
      config: { permission: 'profile.use' },
      schema: { body: syncPullRequestSchema, response: { 200: syncPullResponseSchema, ...errors } },
    },
    (request) => service.pull(services, authOf(request), request.body),
  );

  app.post(
    '/sync/ids',
    {
      config: { permission: 'profile.use' },
      schema: { body: syncIdsRequestSchema, response: { 200: syncIdsResponseSchema, ...errors } },
    },
    (request) => service.ids(services, authOf(request), request.body.table),
  );

  app.post(
    '/sync/rows',
    {
      config: { permission: 'profile.use' },
      schema: { body: syncRowsRequestSchema, response: { 200: syncRowsResponseSchema, ...errors } },
    },
    (request) => service.rows(services, authOf(request), request.body),
  );

  app.post(
    '/sync/upload',
    {
      config: { permission: 'profile.use' },
      schema: {
        body: syncUploadRequestSchema,
        response: { 200: syncUploadResponseSchema, ...errors },
      },
    },
    (request) => service.upload(services, authOf(request), request.body.ops),
  );

  return Promise.resolve();
};
