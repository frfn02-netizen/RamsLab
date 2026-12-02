import type { Request, Response } from "express";
import { MongoServerError, ObjectId } from "mongodb";
import { ZodError } from "zod";
import { SECURITY_LIMITS } from "../../config/security.js";
import {
  createPublicServiceSchema,
  createPublicServiceProjectSchema,
  updatePublicServiceSchema,
  updatePublicServiceProjectSchema,
} from "./public-service.schema.js";
import {
  createPublicService,
  createPublicServiceProject,
  deletePublicService,
  deletePublicServiceProject,
  findAllPublicServices,
  findAllPublicServiceProjects,
  findPublicServiceById,
  findPublicServiceProjectById,
  findPublicServiceProjectsWithFilters,
  updatePublicService,
  updatePublicServiceProject,
} from "./public-service.repository.js";
import type {
  PublicService,
  PublicServiceProject,
} from "./public-service.types.js";
import { uploadPublicServiceImage } from "../../lib/cloudinary.js";

const MAX_PUBLIC_SERVICE_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_EXTENSIONS = /\.(jpg|jpeg|png|webp|gif)$/i;

function validationError(error: unknown): error is ZodError {
  return error instanceof ZodError;
}

function duplicateError(error: unknown): boolean {
  return error instanceof MongoServerError && error.code === 11000;
}
function adminService(service: PublicService) {
  return {
    ...service,
    _id: service._id?.toString(),
    updatedBy: service.updatedBy?.toString(),
  };
}

function adminProject(project: PublicServiceProject) {
  return {
    ...project,
    _id: project._id?.toString(),
    updatedBy: project.updatedBy?.toString(),
  };
}

function publicProject(project: PublicServiceProject) {
  return {
    id: project._id?.toString() ?? "",
    yearGroup: project.yearGroup,
    title: project.title,
    executingEntity: project.executingEntity,
    client: project.client,
    period: project.period,
    order: project.order,
  };
}

function resolveDescription(service: PublicService) {
  return (
    service.description ??
    service.shortDescription ??
    service.detailedDescription
  );
}

function publicService(service: PublicService, detail = false) {
  return {
    id: service._id?.toString() ?? "",
    code: service.code,
    title: service.title,
    description: resolveDescription(service),
    images: service.images ?? [],
    order: service.order,
    ...(detail
      ? {
          companies: service.companies
            .filter((company) => company.published)
            .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name)),
          jobs: service.jobs
            .filter((job) => job.published)
            .sort(
              (a, b) => a.order - b.order || a.name.en.localeCompare(b.name.en),
            ),
        }
      : {}),
  };
}

export async function getPublicServiceListController(
  _req: Request,
  res: Response,
) {
  try {
    return res.json({
      success: true,
      data: (await findAllPublicServices()).map(adminService),
    });
  } catch {
    return res
      .status(500)
      .json({ success: false, message: "Failed to fetch public services" });
  }
}

export async function getPublicServiceController(req: Request, res: Response) {
  const id = req.params.id as string;
  if (!ObjectId.isValid(id)) {
    return res
      .status(400)
      .json({ success: false, message: "Invalid service ID" });
  }
  try {
    const service = await findPublicServiceById(id);
    if (!service) {
      return res
        .status(404)
        .json({ success: false, message: "Service not found" });
    }
    return res.json({ success: true, data: adminService(service) });
  } catch {
    return res
      .status(500)
      .json({ success: false, message: "Failed to fetch public service" });
  }
}

export async function createPublicServiceController(
  req: Request,
  res: Response,
) {
  try {
    const service = await createPublicService(
      createPublicServiceSchema.parse(req.body),
      req.user?.userId,
    );
    return res.status(201).json({ success: true, data: adminService(service) });
  } catch (error: unknown) {
    if (validationError(error)) {
      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: error.issues,
      });
    }
    if (duplicateError(error)) {
      return res.status(409).json({
        success: false,
        message: "Public service code already exists",
      });
    }
    return res
      .status(500)
      .json({ success: false, message: "Failed to create public service" });
  }
}

export async function updatePublicServiceController(
  req: Request,
  res: Response,
) {
  const id = req.params.id as string;
  if (!ObjectId.isValid(id)) {
    return res
      .status(400)
      .json({ success: false, message: "Invalid service ID" });
  }
  try {
    const service = await updatePublicService(
      id,
      updatePublicServiceSchema.parse(req.body),
      req.user?.userId,
    );
    if (!service) {
      return res
        .status(404)
        .json({ success: false, message: "Service not found" });
    }
    return res.json({ success: true, data: adminService(service) });
  } catch (error: unknown) {
    if (validationError(error)) {
      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: error.issues,
      });
    }
    if (duplicateError(error)) {
      return res.status(409).json({
        success: false,
        message: "Public service code already exists",
      });
    }
    return res
      .status(500)
      .json({ success: false, message: "Failed to update public service" });
  }
}

export async function deletePublicServiceController(
  req: Request,
  res: Response,
) {
  const id = req.params.id as string;
  if (!ObjectId.isValid(id)) {
    return res
      .status(400)
      .json({ success: false, message: "Invalid service ID" });
  }
  try {
    if (!(await deletePublicService(id))) {
      return res
        .status(404)
        .json({ success: false, message: "Service not found" });
    }
    return res.json({ success: true, message: "Service deleted successfully" });
  } catch {
    return res
      .status(500)
      .json({ success: false, message: "Failed to delete public service" });
  }
}

export async function uploadPublicServiceImageController(
  req: Request,
  res: Response,
) {
  const image = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  const contentType = req.headers["content-type"] ?? "";
  const filename =
    typeof req.query.filename === "string" ? req.query.filename : "";
  const id = req.params.id as string;
  if (!ObjectId.isValid(id)) {
    return res
      .status(400)
      .json({ success: false, message: "Invalid service ID" });
  }
  if (!contentType.startsWith("image/")) {
    return res
      .status(400)
      .json({ success: false, message: "Image file required" });
  }
  if (filename && !ALLOWED_IMAGE_EXTENSIONS.test(filename)) {
    return res.status(400).json({
      success: false,
      message: "Only JPG, PNG, WebP, and GIF files are supported",
    });
  }
  if (!image.length || image.length > MAX_PUBLIC_SERVICE_IMAGE_BYTES) {
    return res
      .status(400)
      .json({ success: false, message: "Image must be 5 MB or smaller" });
  }
  try {
    if (!(await findPublicServiceById(id))) {
      return res
        .status(404)
        .json({ success: false, message: "Service not found" });
    }
    const uploaded = await uploadPublicServiceImage(image);
    return res.json({ success: true, data: uploaded });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Failed to upload public service image",
    });
  }
}

export async function getPublicPublicServiceListController(
  _req: Request,
  res: Response,
) {
  try {
    const services = await findAllPublicServices({ publishedOnly: true });
    return res.json({
      success: true,
      data: {
        services: services.map((service) => publicService(service)),
      },
    });
  } catch {
    return res
      .status(500)
      .json({ success: false, message: "Failed to fetch public service page" });
  }
}

export async function getPublicPublicServiceDetailController(
  _req: Request,
  res: Response,
) {
  const id = _req.params.id as string;
  if (!ObjectId.isValid(id)) {
    return res
      .status(404)
      .json({ success: false, message: "Service not found" });
  }
  try {
    const service = await findPublicServiceById(id);
    if (!service?.published) {
      return res
        .status(404)
        .json({ success: false, message: "Service not found" });
    }
    return res.json({ success: true, data: publicService(service, true) });
  } catch {
    return res
      .status(500)
      .json({ success: false, message: "Failed to fetch public service" });
  }
}

export async function getPublicServiceProjectListController(
  _req: Request,
  res: Response,
) {
  try {
    return res.json({
      success: true,
      data: (await findAllPublicServiceProjects()).map(adminProject),
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Failed to fetch public service projects",
    });
  }
}

export async function getPublicServiceProjectController(
  req: Request,
  res: Response,
) {
  const id = req.params.id as string;
  if (!ObjectId.isValid(id)) {
    return res
      .status(400)
      .json({ success: false, message: "Invalid project ID" });
  }
  try {
    const project = await findPublicServiceProjectById(id);
    if (!project) {
      return res
        .status(404)
        .json({ success: false, message: "Project not found" });
    }
    return res.json({ success: true, data: adminProject(project) });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Failed to fetch public service project",
    });
  }
}

export async function createPublicServiceProjectController(
  req: Request,
  res: Response,
) {
  try {
    const project = await createPublicServiceProject(
      createPublicServiceProjectSchema.parse(req.body),
      req.user?.userId,
    );
    return res.status(201).json({ success: true, data: adminProject(project) });
  } catch (error: unknown) {
    if (validationError(error)) {
      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: error.issues,
      });
    }
    if (duplicateError(error)) {
      return res.status(409).json({
        success: false,
        message: "Public service project code already exists",
      });
    }
    return res.status(500).json({
      success: false,
      message: "Failed to create public service project",
    });
  }
}

export async function updatePublicServiceProjectController(
  req: Request,
  res: Response,
) {
  const id = req.params.id as string;
  if (!ObjectId.isValid(id)) {
    return res
      .status(400)
      .json({ success: false, message: "Invalid project ID" });
  }
  try {
    const project = await updatePublicServiceProject(
      id,
      updatePublicServiceProjectSchema.parse(req.body),
      req.user?.userId,
    );
    if (!project) {
      return res
        .status(404)
        .json({ success: false, message: "Project not found" });
    }
    return res.json({ success: true, data: adminProject(project) });
  } catch (error: unknown) {
    if (validationError(error)) {
      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: error.issues,
      });
    }
    if (duplicateError(error)) {
      return res.status(409).json({
        success: false,
        message: "Public service project code already exists",
      });
    }
    return res.status(500).json({
      success: false,
      message: "Failed to update public service project",
    });
  }
}

export async function deletePublicServiceProjectController(
  req: Request,
  res: Response,
) {
  const id = req.params.id as string;
  if (!ObjectId.isValid(id)) {
    return res
      .status(400)
      .json({ success: false, message: "Invalid project ID" });
  }
  try {
    if (!(await deletePublicServiceProject(id))) {
      return res
        .status(404)
        .json({ success: false, message: "Project not found" });
    }
    return res.json({
      success: true,
      message: "Project deleted successfully",
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Failed to delete public service project",
    });
  }
}

export async function getPublicServiceProjectListPublicController(
  req: Request,
  res: Response,
) {
  try {
    const search =
      typeof req.query.search === "string"
        ? req.query.search.trim()
        : undefined;
    if (search && search.length > SECURITY_LIMITS.maxSearchLength) {
      return res.status(400).json({
        success: false,
        message: "Search query too long",
      });
    }

    const yearGroup =
      typeof req.query.yearGroup === "string"
        ? req.query.yearGroup.trim()
        : undefined;

    const client =
      typeof req.query.client === "string"
        ? req.query.client.trim()
        : undefined;

    const sortParam = req.query.sort;
    const sort =
      sortParam === "oldest" || sortParam === "newest" ? sortParam : undefined;

    const pageParam = req.query.page;
    const page = pageParam === undefined ? 1 : Number(pageParam);
    const limitParam = req.query.limit;
    const limit = limitParam === undefined ? 20 : Number(limitParam);

    if (
      !Number.isInteger(page) ||
      page < 1 ||
      page > SECURITY_LIMITS.maxPageNumber
    ) {
      return res.status(400).json({ success: false, message: "Invalid page" });
    }
    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > SECURITY_LIMITS.maxPageSize
    ) {
      return res.status(400).json({ success: false, message: "Invalid limit" });
    }

    const result = await findPublicServiceProjectsWithFilters({
      search,
      yearGroup,
      client,
      sort,
      page,
      limit,
      publishedOnly: true,
      includeFacets: true,
    });

    return res.json({
      success: true,
      data: result.items.map(publicProject),
      total: result.total,
      page: result.page,
      limit: result.limit,
      facets: result.facets,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Failed to fetch public service projects",
    });
  }
}
