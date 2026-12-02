import { type Collection, type SortDirection, ObjectId } from "mongodb";
import { randomUUID } from "node:crypto";
import { getDatabase } from "../../config/database.js";
import { SECURITY_LIMITS } from "../../config/security.js";
import type {
  CreatePublicServiceInput,
  CreatePublicServiceProjectInput,
  UpdatePublicServiceInput,
  UpdatePublicServiceProjectInput,
} from "./public-service.schema.js";
import type {
  PublicService,
  PublicServiceCompany,
  PublicServiceJob,
  PublicServiceProject,
} from "./public-service.types.js";

const SERVICES_COLLECTION = "public_services";
const PROJECTS_COLLECTION = "public_service_projects";

export function getPublicServicesCollection(): Collection<PublicService> {
  return getDatabase().collection<PublicService>(SERVICES_COLLECTION);
}

function normalizeCompanies(
  input: CreatePublicServiceInput["companies"],
): PublicServiceCompany[] {
  return input.map((company) => ({
    ...company,
    id: company.id || randomUUID(),
  }));
}

function normalizeJobs(
  input: CreatePublicServiceInput["jobs"],
): PublicServiceJob[] {
  return input.map((job) => ({
    ...job,
    id: job.id || randomUUID(),
  }));
}

export async function findAllPublicServices(options?: {
  publishedOnly?: boolean;
}): Promise<PublicService[]> {
  const filter = options?.publishedOnly ? { published: true } : {};
  return getPublicServicesCollection()
    .find(filter)
    .sort({ order: 1, "title.en": 1 })
    .limit(SECURITY_LIMITS.maxListResults)
    .toArray();
}

export async function findPublicServiceById(
  id: string,
): Promise<PublicService | null> {
  if (!ObjectId.isValid(id)) return null;
  return getPublicServicesCollection().findOne({ _id: new ObjectId(id) });
}

export async function createPublicService(
  input: CreatePublicServiceInput,
  updatedBy?: string,
): Promise<PublicService> {
  const now = new Date();
  const service: PublicService = {
    ...input,
    companies: normalizeCompanies(input.companies),
    jobs: normalizeJobs(input.jobs),
    createdAt: now,
    updatedAt: now,
    ...(updatedBy && ObjectId.isValid(updatedBy)
      ? { updatedBy: new ObjectId(updatedBy) }
      : {}),
  };
  const result = await getPublicServicesCollection().insertOne(service);
  return { ...service, _id: result.insertedId };
}

export async function updatePublicService(
  id: string,
  input: UpdatePublicServiceInput,
  updatedBy?: string,
): Promise<PublicService | null> {
  if (!ObjectId.isValid(id)) return null;
  const { companies, jobs, ...fields } = input;
  const update: Partial<PublicService> = {
    ...fields,
    ...(companies ? { companies: normalizeCompanies(companies) } : {}),
    ...(jobs ? { jobs: normalizeJobs(jobs) } : {}),
    updatedAt: new Date(),
    ...(updatedBy && ObjectId.isValid(updatedBy)
      ? { updatedBy: new ObjectId(updatedBy) }
      : {}),
  };
  return getPublicServicesCollection().findOneAndUpdate(
    { _id: new ObjectId(id) },
    { $set: update },
    { returnDocument: "after" },
  );
}

export async function deletePublicService(id: string): Promise<boolean> {
  if (!ObjectId.isValid(id)) return false;
  const result = await getPublicServicesCollection().deleteOne({
    _id: new ObjectId(id),
  });
  return result.deletedCount === 1;
}

export function getPublicServiceProjectsCollection(): Collection<PublicServiceProject> {
  return getDatabase().collection<PublicServiceProject>(PROJECTS_COLLECTION);
}

export async function findAllPublicServiceProjects(options?: {
  publishedOnly?: boolean;
}): Promise<PublicServiceProject[]> {
  const filter = options?.publishedOnly ? { published: true } : {};
  return getPublicServiceProjectsCollection()
    .find(filter)
    .sort({ order: 1, "title.en": 1 })
    .limit(SECURITY_LIMITS.maxListResults)
    .toArray();
}

export async function findPublicServiceProjectById(
  id: string,
): Promise<PublicServiceProject | null> {
  if (!ObjectId.isValid(id)) return null;
  return getPublicServiceProjectsCollection().findOne({
    _id: new ObjectId(id),
  });
}

export async function createPublicServiceProject(
  input: CreatePublicServiceProjectInput,
  updatedBy?: string,
): Promise<PublicServiceProject> {
  const now = new Date();
  const project: PublicServiceProject = {
    ...input,
    createdAt: now,
    updatedAt: now,
    ...(updatedBy && ObjectId.isValid(updatedBy)
      ? { updatedBy: new ObjectId(updatedBy) }
      : {}),
  };
  const result = await getPublicServiceProjectsCollection().insertOne(project);
  return { ...project, _id: result.insertedId };
}

export async function updatePublicServiceProject(
  id: string,
  input: UpdatePublicServiceProjectInput,
  updatedBy?: string,
): Promise<PublicServiceProject | null> {
  if (!ObjectId.isValid(id)) return null;
  const update: Partial<PublicServiceProject> = {
    ...input,
    updatedAt: new Date(),
    ...(updatedBy && ObjectId.isValid(updatedBy)
      ? { updatedBy: new ObjectId(updatedBy) }
      : {}),
  };
  return getPublicServiceProjectsCollection().findOneAndUpdate(
    { _id: new ObjectId(id) },
    { $set: update },
    { returnDocument: "after" },
  );
}

export async function deletePublicServiceProject(id: string): Promise<boolean> {
  if (!ObjectId.isValid(id)) return false;
  const result = await getPublicServiceProjectsCollection().deleteOne({
    _id: new ObjectId(id),
  });
  return result.deletedCount === 1;
}

export interface PublicServiceProjectQueryOptions {
  search?: string;
  yearGroup?: string;
  client?: string;
  sort?: "newest" | "oldest";
  page?: number;
  limit?: number;
  publishedOnly?: boolean;
  includeFacets?: boolean;
}

export interface PublicServiceProjectFacets {
  yearGroups: string[];
  clients: string[];
}

export interface PublicServiceProjectListResult {
  items: PublicServiceProject[];
  total: number;
  page: number;
  limit: number;
  facets?: PublicServiceProjectFacets;
}

export async function findPublicServiceProjectsWithFilters(
  options?: PublicServiceProjectQueryOptions,
): Promise<PublicServiceProjectListResult> {
  const filter: Record<string, unknown> = {};

  if (options?.publishedOnly) {
    filter.published = true;
  }

  if (options?.search) {
    const escaped = options.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = { $regex: escaped, $options: "i" };
    filter.$or = [
      { "title.en": regex },
      { "title.id": regex },
      { client: regex },
      { executingEntity: regex },
    ];
  }

  if (options?.yearGroup) {
    filter.yearGroup = options.yearGroup;
  }

  if (options?.client) {
    filter.client = options.client;
  }

  const sortDirection: SortDirection = options?.sort === "oldest" ? 1 : -1;
  const sort: Record<string, SortDirection> = {
    createdAt: sortDirection,
    order: 1,
    "title.en": 1,
  };

  const page = Math.max(1, options?.page ?? 1);
  const limit = Math.min(
    SECURITY_LIMITS.maxPageSize,
    Math.max(1, options?.limit ?? 20),
  );

  const collection = getPublicServiceProjectsCollection();
  const total = await collection.countDocuments(filter);
  const items = await collection
    .find(filter)
    .sort(sort)
    .skip((page - 1) * limit)
    .limit(limit)
    .toArray();

  if (!options?.includeFacets) {
    return { items, total, page, limit };
  }

  const facetsFilter: Record<string, unknown> = {};
  if (options?.publishedOnly) {
    facetsFilter.published = true;
  }

  const [yearGroupValues, clientValues] = await Promise.all([
    collection.distinct("yearGroup", facetsFilter),
    collection.distinct("client", facetsFilter),
  ]);

  return {
    items,
    total,
    page,
    limit,
    facets: {
      yearGroups: (yearGroupValues as string[]).sort(),
      clients: (clientValues as string[]).sort(),
    },
  };
}
