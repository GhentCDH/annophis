import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query } from '@nestjs/common';

import { CreateCorpus, CreateCorpusText, ExternalTextId, PageQuery, UpdateCorpus } from '@annophis/contracts';
import { ZodPipe } from '@annophis/service-kit';

import { UuidPipe, orNotFound } from './http';
import { PRISMA } from './prisma';
import type { prisma } from './prisma';

@Controller('corpora')
export class CorporaController {
  constructor(@Inject(PRISMA) private readonly db: typeof prisma) {}

  @Get()
  async list(@Query(new ZodPipe(PageQuery)) { limit, offset }: PageQuery) {
    const [items, total] = await Promise.all([
      this.db.corpus.findMany({ skip: offset, take: limit, orderBy: { createdAt: 'asc' } }),
      this.db.corpus.count(),
    ]);
    return { items, total };
  }

  @Post()
  create(@Body(new ZodPipe(CreateCorpus)) data: CreateCorpus) {
    return this.db.corpus.create({ data });
  }

  @Get(':id')
  get(@Param('id', UuidPipe) id: string) {
    return orNotFound(this.db.corpus.findUnique({ where: { id } }), 'corpus');
  }

  @Patch(':id')
  update(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(UpdateCorpus)) data: UpdateCorpus) {
    return this.db.corpus.update({ where: { id }, data });
  }

  /** Also removes its texts and project links (cascade, without events of their own). */
  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', UuidPipe) id: string) {
    await this.db.corpus.delete({ where: { id } });
  }

  @Get(':id/texts')
  async texts(@Param('id', UuidPipe) corpusId: string, @Query(new ZodPipe(PageQuery)) { limit, offset }: PageQuery) {
    await orNotFound(this.db.corpus.findUnique({ where: { id: corpusId }, select: { id: true } }), 'corpus');
    const [items, total] = await Promise.all([
      this.db.text.findMany({ where: { corpusId }, skip: offset, take: limit, orderBy: { createdAt: 'asc' } }),
      this.db.text.count({ where: { corpusId } }),
    ]);
    return { items, total };
  }

  /** Adds a text (by its id in a text service) to the corpus. 409 when it is already in it. */
  @Post(':id/texts')
  addText(@Param('id', UuidPipe) corpusId: string, @Body(new ZodPipe(CreateCorpusText)) { externalId }: CreateCorpusText) {
    return this.db.text.create({ data: { corpusId, externalId } });
  }

  /** `externalId` is URL-encoded. */
  @Delete(':id/texts/:externalId')
  @HttpCode(204)
  async removeText(@Param('id', UuidPipe) corpusId: string, @Param('externalId', new ZodPipe(ExternalTextId)) externalId: string) {
    await this.db.text.delete({ where: { corpusId_externalId: { corpusId, externalId } } });
  }
}
