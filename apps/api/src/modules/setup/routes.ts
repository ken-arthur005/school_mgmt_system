import {
  classCreateSchema,
  classEditSchema,
  classTeachersSchema,
  classYearQuerySchema,
  errorResponseSchema,
  formTeacherSchema,
  idParamsSchema,
  levelCreateSchema,
  levelEditSchema,
  levelListResponseSchema,
  levelOrderSchema,
  levelSubjectsSchema,
  schoolToday,
  setupClassDetailSchema,
  setupClassesResponseSchema,
  subjectCreateSchema,
  subjectEditSchema,
  subjectListResponseSchema,
  termEditSchema,
  termParamsSchema,
  yearCreateSchema,
  yearEditSchema,
  yearListResponseSchema,
} from '@school-mgmt/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { authOf } from '../../plugins/auth';
import type { Services } from '../../services';
import * as classes from './classes';
import * as levels from './levels';
import * as subjects from './subjects';
import * as teachers from './teachers';
import * as years from './years';

const errors = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  403: errorResponseSchema,
  404: errorResponseSchema,
  409: errorResponseSchema,
};

/** The office needs the years, levels and subjects to set up classes, but doesn't change them. */
const read = { permission: ['setup.manage', 'classes.manage'] } as const;
const manage = { permission: 'setup.manage' } as const;
const manageClasses = { permission: 'classes.manage' } as const;

const params = idParamsSchema;
const yearList = { 200: yearListResponseSchema, ...errors };
const levelList = { 200: levelListResponseSchema, ...errors };
const subjectList = { 200: subjectListResponseSchema, ...errors };
const classList = { 200: setupClassesResponseSchema, ...errors };
const classDetail = { 200: setupClassDetailSchema, ...errors };

/** Every change answers with the fresh list (or class), so the screen updates at once. */
export const setupRoutes: FastifyPluginAsyncZod<{ services: Services; now: () => Date }> = (
  app,
  { services, now },
) => {
  const today = () => schoolToday(now());

  // Years and terms
  app.get('/setup/years', { config: read, schema: { response: yearList } }, (request) =>
    years.listYears(services, authOf(request), today()),
  );
  app.post(
    '/setup/years',
    { config: manage, schema: { body: yearCreateSchema, response: yearList } },
    async (request) => {
      const user = authOf(request);
      await years.createYear(services, user, request.body);
      return years.listYears(services, user, today());
    },
  );
  app.patch(
    '/setup/years/:id',
    { config: manage, schema: { params, body: yearEditSchema, response: yearList } },
    async (request) => {
      const user = authOf(request);
      await years.editYear(services, user, request.params.id, request.body, today());
      return years.listYears(services, user, today());
    },
  );
  app.post(
    '/setup/years/:id/archive',
    { config: manage, schema: { params, response: yearList } },
    async (request) => {
      const user = authOf(request);
      await years.archiveYear(services, user, request.params.id);
      return years.listYears(services, user, today());
    },
  );
  app.post(
    '/setup/years/:id/restore',
    { config: manage, schema: { params, response: yearList } },
    async (request) => {
      const user = authOf(request);
      await years.restoreYear(services, user, request.params.id);
      return years.listYears(services, user, today());
    },
  );
  app.put(
    '/setup/years/:id/terms/:number',
    {
      config: manage,
      schema: { params: termParamsSchema, body: termEditSchema, response: yearList },
    },
    async (request) => {
      const user = authOf(request);
      await years.setTerm(services, user, request.params, request.body);
      return years.listYears(services, user, today());
    },
  );
  app.post(
    '/setup/years/:id/terms/:number/archive',
    { config: manage, schema: { params: termParamsSchema, response: yearList } },
    async (request) => {
      const user = authOf(request);
      await years.removeTerm(services, user, request.params);
      return years.listYears(services, user, today());
    },
  );

  // Levels
  app.get('/setup/levels', { config: read, schema: { response: levelList } }, (request) =>
    levels.listLevels(services, authOf(request)),
  );
  app.post(
    '/setup/levels',
    { config: manage, schema: { body: levelCreateSchema, response: levelList } },
    async (request) => {
      const user = authOf(request);
      await levels.createLevel(services, user, request.body);
      return levels.listLevels(services, user);
    },
  );
  app.put(
    '/setup/levels/order',
    { config: manage, schema: { body: levelOrderSchema, response: levelList } },
    async (request) => {
      const user = authOf(request);
      await levels.orderLevels(services, user, request.body.ids);
      return levels.listLevels(services, user);
    },
  );
  app.patch(
    '/setup/levels/:id',
    { config: manage, schema: { params, body: levelEditSchema, response: levelList } },
    async (request) => {
      const user = authOf(request);
      await levels.editLevel(services, user, request.params.id, request.body, today());
      return levels.listLevels(services, user);
    },
  );
  app.post(
    '/setup/levels/:id/archive',
    { config: manage, schema: { params, response: levelList } },
    async (request) => {
      const user = authOf(request);
      await levels.archiveLevel(services, user, request.params.id);
      return levels.listLevels(services, user);
    },
  );
  app.post(
    '/setup/levels/:id/restore',
    { config: manage, schema: { params, response: levelList } },
    async (request) => {
      const user = authOf(request);
      await levels.restoreLevel(services, user, request.params.id);
      return levels.listLevels(services, user);
    },
  );

  // Subjects
  app.get('/setup/subjects', { config: read, schema: { response: subjectList } }, (request) =>
    subjects.listSubjects(services, authOf(request), today()),
  );
  app.post(
    '/setup/subjects',
    { config: manage, schema: { body: subjectCreateSchema, response: subjectList } },
    async (request) => {
      const user = authOf(request);
      await subjects.createSubject(services, user, request.body);
      return subjects.listSubjects(services, user, today());
    },
  );
  app.patch(
    '/setup/subjects/:id',
    { config: manage, schema: { params, body: subjectEditSchema, response: subjectList } },
    async (request) => {
      const user = authOf(request);
      await subjects.editSubject(services, user, request.params.id, request.body);
      return subjects.listSubjects(services, user, today());
    },
  );
  app.post(
    '/setup/subjects/:id/archive',
    { config: manage, schema: { params, response: subjectList } },
    async (request) => {
      const user = authOf(request);
      await subjects.archiveSubject(services, user, request.params.id, today());
      return subjects.listSubjects(services, user, today());
    },
  );
  app.post(
    '/setup/subjects/:id/restore',
    { config: manage, schema: { params, response: subjectList } },
    async (request) => {
      const user = authOf(request);
      await subjects.restoreSubject(services, user, request.params.id);
      return subjects.listSubjects(services, user, today());
    },
  );

  // Classes and the subjects they take
  app.get(
    '/setup/classes',
    { config: manageClasses, schema: { querystring: classYearQuerySchema, response: classList } },
    (request) => classes.listClasses(services, authOf(request), request.query.yearId, today()),
  );
  app.post(
    '/setup/classes',
    { config: manageClasses, schema: { body: classCreateSchema, response: classList } },
    async (request) => {
      const user = authOf(request);
      await classes.createClass(services, user, request.body, today());
      return classes.listClasses(services, user, request.body.academicYearId, today());
    },
  );
  app.patch(
    '/setup/classes/:id',
    { config: manageClasses, schema: { params, body: classEditSchema, response: classList } },
    async (request) => {
      const user = authOf(request);
      const { id } = request.params;
      const yearId = await classes.editClass(services, user, id, request.body, today());
      return classes.listClasses(services, user, yearId, today());
    },
  );
  app.post(
    '/setup/classes/:id/archive',
    { config: manageClasses, schema: { params, response: classList } },
    async (request) => {
      const user = authOf(request);
      const yearId = await classes.archiveClass(services, user, request.params.id, today());
      return classes.listClasses(services, user, yearId, today());
    },
  );
  app.post(
    '/setup/classes/:id/restore',
    { config: manageClasses, schema: { params, response: classList } },
    async (request) => {
      const user = authOf(request);
      const yearId = await classes.restoreClass(services, user, request.params.id, today());
      return classes.listClasses(services, user, yearId, today());
    },
  );
  app.put(
    '/setup/levels/:id/subjects',
    { config: manageClasses, schema: { params, body: levelSubjectsSchema, response: classList } },
    async (request) => {
      const user = authOf(request);
      const { params: level, body } = request;
      await classes.setLevelSubjects(services, user, level.id, body, today());
      return classes.listClasses(services, user, body.academicYearId, today());
    },
  );

  // Who teaches what
  app.get(
    '/setup/classes/:id',
    { config: manageClasses, schema: { params, response: classDetail } },
    (request) => teachers.getClass(services, authOf(request), request.params.id, today()),
  );
  app.put(
    '/setup/classes/:id/form-teacher',
    { config: manageClasses, schema: { params, body: formTeacherSchema, response: classDetail } },
    async (request) => {
      const user = authOf(request);
      const { id } = request.params;
      await teachers.setFormTeacher(services, user, id, request.body.staffId, today());
      return teachers.getClass(services, user, id, today());
    },
  );
  app.put(
    '/setup/classes/:id/teachers',
    { config: manageClasses, schema: { params, body: classTeachersSchema, response: classDetail } },
    async (request) => {
      const user = authOf(request);
      const { id } = request.params;
      await teachers.setTeachers(services, user, id, request.body, today());
      return teachers.getClass(services, user, id, today());
    },
  );

  return Promise.resolve();
};
