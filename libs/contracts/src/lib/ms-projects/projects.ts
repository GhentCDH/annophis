import { z } from 'zod';

import { page } from '../common';

/** ms-projects: `/projects`. */

export const Project = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  description: z.string().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Project = z.infer<typeof Project>;
export const ProjectPage = page(Project);
export type ProjectPage = z.infer<typeof ProjectPage>;

/** POST /projects */
export const CreateProject = z.strictObject({
  name: z.string().trim().min(1),
  description: z.string().nullable().optional(),
});
export type CreateProject = z.infer<typeof CreateProject>;

/** PATCH /projects/:id */
export const UpdateProject = CreateProject.partial();
export type UpdateProject = z.infer<typeof UpdateProject>;

/** PUT /projects/:id/corpora/:corpusId (no body) links a corpus to a project. */
export const ProjectCorpus = z.object({
  projectId: z.uuid(),
  corpusId: z.uuid(),
  createdAt: z.iso.datetime(),
});
export type ProjectCorpus = z.infer<typeof ProjectCorpus>;

export const ProjectRole = z.enum(['owner', 'editor', 'viewer']);
export type ProjectRole = z.infer<typeof ProjectRole>;

export const ProjectMember = z.object({
  projectId: z.uuid(),
  userId: z.uuid(),
  role: ProjectRole,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type ProjectMember = z.infer<typeof ProjectMember>;
export const ProjectMemberPage = page(ProjectMember);
export type ProjectMemberPage = z.infer<typeof ProjectMemberPage>;

/** PUT /projects/:id/members/:userId adds the user or changes their role. */
export const PutProjectMember = z.strictObject({ role: ProjectRole });
export type PutProjectMember = z.infer<typeof PutProjectMember>;
