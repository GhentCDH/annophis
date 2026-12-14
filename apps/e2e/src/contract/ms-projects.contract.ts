import { expect, test } from '@playwright/test';

import {
  Corpus,
  CorpusPage,
  CorpusTextPage,
  CorpusText,
  Project,
  ProjectCorpus,
  ProjectMember,
  ProjectMemberPage,
  ProjectPage,
  User,
  UserPage,
} from '@annophis/contracts';

import { apiKeyHeaders, services } from '../services';

const api = services.find((s) => s.name === 'ms-projects')?.url ?? 'http://localhost:6101';

// provider contract: call the service itself, as another service would
test.use({ extraHTTPHeaders: apiKeyHeaders });

/** Every ms-projects endpoint answers with payloads that parse against its schema in @annophis/contracts. */
test('ms-projects responses match the contracts', async ({ request }) => {
  const json = async (res: Awaited<ReturnType<typeof request.get>>) => {
    expect(res.ok(), `${res.url()} → ${res.status()}`).toBe(true);
    return res.json();
  };

  const project = Project.parse(await json(await request.post(`${api}/projects`, { data: { name: 'contract' } })));
  const corpus = Corpus.parse(await json(await request.post(`${api}/corpora`, { data: { name: 'contract' } })));
  const user = User.parse(await json(await request.post(`${api}/users`, { data: { email: 'contract@example.org' } })));

  try {
    Project.parse(await json(await request.get(`${api}/projects/${project.id}`)));
    Project.parse(await json(await request.patch(`${api}/projects/${project.id}`, { data: { description: 'd' } })));
    ProjectPage.parse(await json(await request.get(`${api}/projects`)));

    ProjectCorpus.parse(await json(await request.put(`${api}/projects/${project.id}/corpora/${corpus.id}`)));
    CorpusPage.parse(await json(await request.get(`${api}/projects/${project.id}/corpora`)));
    CorpusPage.parse(await json(await request.get(`${api}/corpora`)));

    const urn = `urn:cts:greekLit:contract-${Date.now()}`;
    CorpusText.parse(await json(await request.post(`${api}/corpora/${corpus.id}/texts`, { data: { externalId: urn } })));
    CorpusTextPage.parse(await json(await request.get(`${api}/corpora/${corpus.id}/texts`)));

    ProjectMember.parse(await json(await request.put(`${api}/projects/${project.id}/members/${user.id}`, { data: { role: 'owner' } })));
    ProjectMemberPage.parse(await json(await request.get(`${api}/projects/${project.id}/members`)));

    User.parse(await json(await request.get(`${api}/users/${user.id}`)));
    UserPage.parse(await json(await request.get(`${api}/users`)));
  } finally {
    await request.delete(`${api}/projects/${project.id}`);
    await request.delete(`${api}/corpora/${corpus.id}`);
    await request.delete(`${api}/users/${user.id}`);
  }
});
