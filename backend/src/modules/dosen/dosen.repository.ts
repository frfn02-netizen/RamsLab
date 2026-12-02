import { Collection, ObjectId } from "mongodb";
import { getDatabase } from "../../config/database.js";
import type { Dosen } from "./dosen.types.js";
import type { CreateDosenInput, UpdateDosenInput } from "./dosen.schema.js";
import { SECURITY_LIMITS } from "../../config/security.js";

const DOSEN_COLLECTION = "dosen";

export function getDosenCollection(): Collection<Dosen> {
  return getDatabase().collection<Dosen>(DOSEN_COLLECTION);
}

// ========================================
// FIND BY USER
// ========================================

export async function findDosenByUserId(
  userId: ObjectId,
): Promise<Dosen | null> {
  const collection = getDosenCollection();

  return collection.findOne({
    userId,
  });
}

// ========================================
// FIND BY ID
// ========================================

export async function findDosenById(id: string): Promise<Dosen | null> {
  if (!ObjectId.isValid(id)) {
    return null;
  }

  const collection = getDosenCollection();

  return collection.findOne({
    _id: new ObjectId(id),
  });
}

// ========================================
// FIND BY EMPLOYEE ID
// ========================================

export async function findDosenByEmployeeId(
  employeeId: string,
): Promise<Dosen | null> {
  const collection = getDosenCollection();

  return collection.findOne({
    employeeId,
  });
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Finds another lecturer profile that already uses the given email address
 * (case-insensitive). `excludeId` skips the profile currently being updated.
 */
export async function findDosenByEmail(
  email: string,
  excludeId?: ObjectId,
): Promise<Dosen | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;

  const filter: Record<string, unknown> = {
    email: { $regex: `^${escapeRegExp(normalized)}$`, $options: "i" },
  };
  if (excludeId) {
    filter._id = { $ne: excludeId };
  }

  return getDosenCollection().findOne(filter);
}

/**
 * Detects a profile conflict before an auth account is provisioned. The
 * employeeId unique index is the final guarantee; nip and nidn are checked
 * here because they are not uniquely indexed for legacy records.
 */
export async function findDosenConflict(input: {
  employeeId?: string;
  nip?: string;
  nidn?: string;
}): Promise<"employeeId" | "nip" | "nidn" | null> {
  const filters: Record<string, string>[] = [];
  if (input.employeeId) filters.push({ employeeId: input.employeeId });
  if (input.nip) filters.push({ nip: input.nip });
  if (input.nidn) filters.push({ nidn: input.nidn });
  if (filters.length === 0) return null;

  const match = await getDosenCollection().findOne(
    { $or: filters },
    { projection: { employeeId: 1, nip: 1, nidn: 1 } },
  );
  if (!match) return null;
  if (input.employeeId && match.employeeId === input.employeeId) {
    return "employeeId";
  }
  if (input.nip && match.nip === input.nip) return "nip";
  return "nidn";
}

// ========================================
// LIST DOSEN
// ========================================

export async function findAllDosen(options?: {
  publicOnly?: boolean;
}): Promise<Dosen[]> {
  const collection = getDosenCollection();

  const filter: Record<string, unknown> = {};

  if (options?.publicOnly) {
    filter.isPublic = true;
  }

  return collection
    .find(filter)
    .sort({
      fullName: 1,
    })
    .limit(SECURITY_LIMITS.maxListResults)
    .toArray();
}

// ========================================
// CREATE
// ========================================

export async function createDosen(input: CreateDosenInput): Promise<Dosen> {
  const collection = getDosenCollection();

  const now = new Date();

  const dosen: Dosen = {
    userId: new ObjectId(input.userId),

    fullName: input.fullName,

    employeeId: input.employeeId,

    nip: input.nip,

    nidn: input.nidn,

    faculty: input.faculty,

    department: input.department,

    institution: input.institution,

    program: input.program,

    title: input.title,

    position: input.position,

    specialization: input.specialization,

    email: input.email,

    phone: input.phone,

    photo: input.photo,

    bio: input.bio,

    linkedin: input.linkedin,

    showNip: input.showNip,

    showNidn: input.showNidn,

    showEmail: input.showEmail,

    education: input.education,

    sintaUrl: input.sintaUrl,

    googleScholarUrl: input.googleScholarUrl,

    scopusUrl: input.scopusUrl,

    orcidUrl: input.orcidUrl,

    hIndex: input.hIndex,

    publicationCount: input.publicationCount,

    projectCount: input.projectCount,

    awardCount: input.awardCount,

    isPublic: input.isPublic,

    publicationIds: (input.publicationIds ?? []).map((id) => new ObjectId(id)),

    createdAt: now,

    updatedAt: now,
  };

  const result = await collection.insertOne(dosen);

  return {
    ...dosen,
    _id: result.insertedId,
  };
}

// ========================================
// UPDATE
// ========================================

export async function updateDosen(
  id: string,
  input: UpdateDosenInput,
): Promise<Dosen | null> {
  if (!ObjectId.isValid(id)) {
    return null;
  }

  const collection = getDosenCollection();

  const { publicationIds, ...rest } = input;
  const updateData = {
    ...rest,
    // Only overwrite associations when the caller explicitly provides them,
    // so unrelated PATCH requests never wipe the lecturer's publications.
    ...(publicationIds !== undefined
      ? { publicationIds: publicationIds.map((id) => new ObjectId(id)) }
      : {}),
    updatedAt: new Date(),
  };

  const result = await collection.findOneAndUpdate(
    {
      _id: new ObjectId(id),
    },
    {
      $set: updateData,
    },
    {
      returnDocument: "after",
    },
  );

  return result;
}

// ========================================
// DELETE
// ========================================

export async function deleteDosen(id: string): Promise<boolean> {
  if (!ObjectId.isValid(id)) {
    return false;
  }

  const collection = getDosenCollection();

  const result = await collection.deleteOne({
    _id: new ObjectId(id),
  });

  return result.deletedCount === 1;
}
// ========================================
// REMOVE PUBLICATION REFERENCE
// ========================================

// Detaches a deleted Publication from every lecturer that references it.
// Lecturer documents are never deleted here; only the association is removed.
export async function removePublicationFromDosen(
  publicationId: string,
): Promise<void> {
  if (!ObjectId.isValid(publicationId)) {
    return;
  }

  await getDosenCollection().updateMany(
    { publicationIds: new ObjectId(publicationId) },
    { $pull: { publicationIds: new ObjectId(publicationId) } },
  );
}
export async function countDosen(): Promise<number> {
  const collection = getDosenCollection();

  return collection.countDocuments();
}
