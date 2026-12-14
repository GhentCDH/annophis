import { z } from 'zod';

import { TextUrn } from '@annophis/domain-types';

import { page } from '../common';

/** ms-projects: `/corpora`. */

export const Corpus = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  description: z.string().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Corpus = z.infer<typeof Corpus>;
export const CorpusPage = page(Corpus);
export type CorpusPage = z.infer<typeof CorpusPage>;

/** POST /corpora */
export const CreateCorpus = z.strictObject({
  name: z.string().trim().min(1),
  description: z.string().nullable().optional(),
});
export type CreateCorpus = z.infer<typeof CreateCorpus>;

/** PATCH /corpora/:id */
export const UpdateCorpus = CreateCorpus.partial();
export type UpdateCorpus = z.infer<typeof UpdateCorpus>;

/** A text of a corpus: the URN of a text in a text service. Key: (corpusId, externalId). */
export const CorpusText = z.object({
  corpusId: z.uuid(),
  externalId: TextUrn,
  createdAt: z.iso.datetime(),
});
export type CorpusText = z.infer<typeof CorpusText>;
export const CorpusTextPage = page(CorpusText);
export type CorpusTextPage = z.infer<typeof CorpusTextPage>;

/** POST /corpora/:id/texts */
export const CreateCorpusText = z.strictObject({ externalId: TextUrn });
export type CreateCorpusText = z.infer<typeof CreateCorpusText>;
