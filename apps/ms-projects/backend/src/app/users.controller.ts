import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query } from '@nestjs/common';

import { CreateUser, PageQuery, UpdateUser } from '@annophis/contracts';
import { ZodPipe } from '@annophis/service-kit';

import { UuidPipe, orNotFound } from './http';
import { PRISMA } from './prisma';
import type { prisma } from './prisma';

@Controller('users')
export class UsersController {
  constructor(@Inject(PRISMA) private readonly db: typeof prisma) {}

  @Get()
  async list(@Query(new ZodPipe(PageQuery)) { limit, offset }: PageQuery) {
    const [items, total] = await Promise.all([
      this.db.user.findMany({ skip: offset, take: limit, orderBy: { createdAt: 'asc' } }),
      this.db.user.count(),
    ]);
    return { items, total };
  }

  @Post()
  create(@Body(new ZodPipe(CreateUser)) data: CreateUser) {
    return this.db.user.create({ data });
  }

  @Get(':id')
  get(@Param('id', UuidPipe) id: string) {
    return orNotFound(this.db.user.findUnique({ where: { id } }), 'user');
  }

  @Patch(':id')
  update(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(UpdateUser)) data: UpdateUser) {
    return this.db.user.update({ where: { id }, data });
  }

  /** Also removes their project memberships (cascade, without events of their own). */
  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', UuidPipe) id: string) {
    await this.db.user.delete({ where: { id } });
  }
}
