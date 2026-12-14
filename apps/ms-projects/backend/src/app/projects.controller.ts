import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Put, Query } from '@nestjs/common';

import { CreateProject, PageQuery, PutProjectMember, UpdateProject } from '@annophis/contracts';
import { ZodPipe } from '@annophis/service-kit';

import { UuidPipe, orNotFound } from './http';
import { PRISMA } from './prisma';
import type { prisma } from './prisma';

// Explicit @Inject: `pnpm dev` runs tsx, which emits no decorator metadata.
@Controller('projects')
export class ProjectsController {
  constructor(@Inject(PRISMA) private readonly db: typeof prisma) {}

  @Get()
  async list(@Query(new ZodPipe(PageQuery)) { limit, offset }: PageQuery) {
    const [items, total] = await Promise.all([
      this.db.project.findMany({ skip: offset, take: limit, orderBy: { createdAt: 'asc' } }),
      this.db.project.count(),
    ]);
    return { items, total };
  }

  @Post()
  create(@Body(new ZodPipe(CreateProject)) data: CreateProject) {
    return this.db.project.create({ data });
  }

  @Get(':id')
  get(@Param('id', UuidPipe) id: string) {
    return orNotFound(this.db.project.findUnique({ where: { id } }), 'project');
  }

  @Patch(':id')
  update(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(UpdateProject)) data: UpdateProject) {
    return this.db.project.update({ where: { id }, data });
  }

  /** Also removes its corpus links and members (cascade, without events of their own). */
  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', UuidPipe) id: string) {
    await this.db.project.delete({ where: { id } });
  }

  /** The corpora this project works with. */
  @Get(':id/corpora')
  async corpora(@Param('id', UuidPipe) id: string, @Query(new ZodPipe(PageQuery)) { limit, offset }: PageQuery) {
    await orNotFound(this.db.project.findUnique({ where: { id }, select: { id: true } }), 'project');
    const where = { projects: { some: { projectId: id } } };
    const [items, total] = await Promise.all([
      this.db.corpus.findMany({ where, skip: offset, take: limit, orderBy: { createdAt: 'asc' } }),
      this.db.corpus.count({ where }),
    ]);
    return { items, total };
  }

  /** Links a corpus to the project. Idempotent. */
  @Put(':id/corpora/:corpusId')
  async link(@Param('id', UuidPipe) projectId: string, @Param('corpusId', UuidPipe) corpusId: string) {
    const key = { projectId_corpusId: { projectId, corpusId } };
    return (
      (await this.db.projectCorpus.findUnique({ where: key })) ??
      this.db.projectCorpus.create({ data: { projectId, corpusId } })
    );
  }

  @Delete(':id/corpora/:corpusId')
  @HttpCode(204)
  async unlink(@Param('id', UuidPipe) projectId: string, @Param('corpusId', UuidPipe) corpusId: string) {
    await this.db.projectCorpus.delete({ where: { projectId_corpusId: { projectId, corpusId } } });
  }

  @Get(':id/members')
  async members(@Param('id', UuidPipe) projectId: string, @Query(new ZodPipe(PageQuery)) { limit, offset }: PageQuery) {
    await orNotFound(this.db.project.findUnique({ where: { id: projectId }, select: { id: true } }), 'project');
    const [items, total] = await Promise.all([
      this.db.projectMember.findMany({ where: { projectId }, skip: offset, take: limit, orderBy: { createdAt: 'asc' } }),
      this.db.projectMember.count({ where: { projectId } }),
    ]);
    return { items, total };
  }

  /** Adds the user to the project, or changes their role. */
  @Put(':id/members/:userId')
  async putMember(
    @Param('id', UuidPipe) projectId: string,
    @Param('userId', UuidPipe) userId: string,
    @Body(new ZodPipe(PutProjectMember)) { role }: PutProjectMember,
  ) {
    const where = { projectId_userId: { projectId, userId } };
    return (await this.db.projectMember.findUnique({ where }))
      ? this.db.projectMember.update({ where, data: { role } })
      : this.db.projectMember.create({ data: { projectId, userId, role } });
  }

  @Delete(':id/members/:userId')
  @HttpCode(204)
  async removeMember(@Param('id', UuidPipe) projectId: string, @Param('userId', UuidPipe) userId: string) {
    await this.db.projectMember.delete({ where: { projectId_userId: { projectId, userId } } });
  }
}
