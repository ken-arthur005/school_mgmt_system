import {
  errorResponseSchema,
  idParamsSchema,
  IMPORT_CONTENT_TYPE,
  IMPORT_MAX_BYTES,
  importCheckSchema,
  importClassesSchema,
  importColumnsSchema,
  importConsentSchema,
  importDecisionsSchema,
  importDraftResponseSchema,
  importJobSchema,
  importLeftOutSchema,
  importRunSchema,
  importUploadQuerySchema,
  importUploadResponseSchema,
  schoolToday,
} from '@school-mgmt/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { authOf } from '../../plugins/auth';
import type { Services } from '../../services';
import * as service from './service';
import { templateFile } from './template';

const config = { permission: 'students.import' } as const;
const params = idParamsSchema;
const errors = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  403: errorResponseSchema,
  404: errorResponseSchema,
  409: errorResponseSchema,
  413: errorResponseSchema,
};
const response = { 200: importJobSchema, ...errors };

/** Importing students from a spreadsheet, a step at a time. */
export const importRoutes: FastifyPluginAsyncZod<{ services: Services; now: () => Date }> = (
  app,
  { services, now },
) => {
  const today = () => schoolToday(now());

  // Registered here only, so no other route accepts files of this kind.
  app.addContentTypeParser(
    IMPORT_CONTENT_TYPE,
    { parseAs: 'buffer', bodyLimit: IMPORT_MAX_BYTES },
    (_request, body, done) => {
      done(null, body);
    },
  );

  app.get('/imports/template', { config }, (_request, reply) =>
    reply
      .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('content-disposition', 'attachment; filename="student-list.xlsx"')
      .send(templateFile()),
  );

  app.get(
    '/imports/draft',
    { config, schema: { response: { 200: importDraftResponseSchema, ...errors } } },
    (request) => service.getDraft(services, authOf(request)),
  );

  app.post(
    '/imports',
    {
      config,
      schema: {
        querystring: importUploadQuerySchema,
        response: { 200: importUploadResponseSchema, ...errors },
      },
    },
    (request) => service.upload(services, authOf(request), request.body, request.query, today()),
  );

  app.get('/imports/:id', { config, schema: { params, response } }, (request) =>
    service.getJob(services, authOf(request), request.params.id),
  );

  app.get(
    '/imports/:id/check',
    { config, schema: { params, response: { 200: importCheckSchema, ...errors } } },
    (request) => service.getCheck(services, authOf(request), request.params.id, today()),
  );

  app.put(
    '/imports/:id/columns',
    { config, schema: { params, body: importColumnsSchema, response } },
    (request) => service.setColumns(services, authOf(request), request.params.id, request.body),
  );

  app.put(
    '/imports/:id/classes',
    { config, schema: { params, body: importClassesSchema, response } },
    (request) => service.setClasses(services, authOf(request), request.params.id, request.body),
  );

  app.put(
    '/imports/:id/left-out',
    { config, schema: { params, body: importLeftOutSchema, response } },
    (request) => service.setLeftOut(services, authOf(request), request.params.id, request.body),
  );

  app.put(
    '/imports/:id/decisions',
    { config, schema: { params, body: importDecisionsSchema, response } },
    (request) => service.setDecisions(services, authOf(request), request.params.id, request.body),
  );

  app.put(
    '/imports/:id/consent',
    { config, schema: { params, body: importConsentSchema, response } },
    (request) =>
      service.setConsent(
        services,
        authOf(request),
        request.params.id,
        request.body.confirmed,
        now(),
      ),
  );

  app.post(
    '/imports/:id/run',
    { config, schema: { params, body: importRunSchema, response } },
    (request) =>
      service.run(services, authOf(request), request.params.id, request.body, now(), today()),
  );

  app.post('/imports/:id/discard', { config, schema: { params, response } }, (request) =>
    service.discard(services, authOf(request), request.params.id, now()),
  );

  return Promise.resolve();
};
