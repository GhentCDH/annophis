import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { PageQuery } from '../common';
import { CorpusPage, CreateCorpus, CreateCorpusText, CorpusText } from './corpora';
import { CreateProject, ProjectCorpus, ProjectMember, ProjectPage, PutProjectMember, UpdateProject } from './projects';
import { CreateUser, User } from './users';

const id = '7b0c2a9e-3f4d-4a8b-9c1e-2d3f4a5b6c7d';
const id2 = '0f9e8d7c-6b5a-4c3d-8e1f-0a1b2c3d4e5f';
const at = '2026-12-14T10:00:00.000Z';
const urn = 'urn:cts:greekLit:tlg0012.tlg001.perseus-grc2';

const cases: [string, z.ZodType, unknown, boolean][] = [
  ['a project page', ProjectPage, { items: [{ id, name: 'P', description: null, createdAt: at, updatedAt: at }], total: 1 }, true],
  ['a project without a timestamp', ProjectPage, { items: [{ id, name: 'P', description: null }], total: 1 }, false],
  ['a new project', CreateProject, { name: 'P', description: 'd' }, true],
  ['a new project with an empty name', CreateProject, { name: '  ' }, false],
  ['a new project with an unknown field', CreateProject, { name: 'P', id }, false],
  ['an empty project update', UpdateProject, {}, true],
  ['a project-corpus link', ProjectCorpus, { projectId: id, corpusId: id2, createdAt: at }, true],
  ['a member', ProjectMember, { projectId: id, userId: id2, role: 'editor', createdAt: at, updatedAt: at }, true],
  ['a member role', PutProjectMember, { role: 'owner' }, true],
  ['an unknown member role', PutProjectMember, { role: 'admin' }, false],
  ['a corpus page', CorpusPage, { items: [{ id, name: 'C', description: null, createdAt: at, updatedAt: at }], total: 1 }, true],
  ['a new corpus', CreateCorpus, { name: 'C' }, true],
  ['a text', CorpusText, { corpusId: id, externalId: urn, createdAt: at }, true],
  ['a new text with a URN', CreateCorpusText, { externalId: urn }, true],
  ['a new text with a plain id', CreateCorpusText, { externalId: 'tlg0012' }, true],
  ['a new text with an empty id', CreateCorpusText, { externalId: '  ' }, false],
  ['a user', User, { id, email: 'a@b.be', displayName: 'A', createdAt: at, updatedAt: at }, true],
  ['a user without email', User, { id, email: null, displayName: null, createdAt: at, updatedAt: at }, true],
  ['a new user with a bad email', CreateUser, { email: 'nope' }, false],
];

describe('ms-projects contracts', () => {
  it.each(cases)('%s', (_, schema, payload, valid) => {
    expect(schema.safeParse(payload).success).toBe(valid);
  });
});

describe('PageQuery', () => {
  it('defaults and coerces query strings', () => {
    expect(PageQuery.parse({})).toEqual({ limit: 100, offset: 0 });
    expect(PageQuery.parse({ limit: '10', offset: '20' })).toEqual({ limit: 10, offset: 20 });
  });

  it.each([{ limit: '0' }, { limit: '1001' }, { offset: '-1' }])('rejects %o', (q) => {
    expect(PageQuery.safeParse(q).success).toBe(false);
  });
});
