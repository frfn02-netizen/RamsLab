import { z } from "zod";
import { isSafeSiteImageUrl } from "../../lib/url-security.js";

const text = z.string().trim().min(1).max(5000);
const contentImageSchema = z.object({
  url: z
    .string()
    .trim()
    .max(1000)
    .refine(
      isSafeSiteImageUrl,
      "Image URL must use HTTPS or a local /assets/ path",
    ),
  publicId: z.string().trim().max(500).optional(),
  position: z
    .object({
      x: z.number().min(0).max(100),
      y: z.number().min(0).max(100),
    })
    .optional(),
});

export const bilingualTextSchema = z.object({
  en: text,
  id: text,
});

const principleFields = z.object({
  title: bilingualTextSchema,
  description: bilingualTextSchema,
});

const fixedPrinciple = <T extends "R" | "A" | "M" | "S">(key: T) =>
  principleFields.extend({ key: z.literal(key) });
const principleTuple = z.tuple([
  fixedPrinciple("R"),
  fixedPrinciple("A"),
  fixedPrinciple("M"),
  fixedPrinciple("S"),
]);
const focusItems = z.tuple([
  bilingualTextSchema,
  bilingualTextSchema,
  bilingualTextSchema,
  bilingualTextSchema,
  bilingualTextSchema,
]);
const addressLines = z.tuple([
  bilingualTextSchema,
  bilingualTextSchema,
  bilingualTextSchema,
  bilingualTextSchema,
]);

const headOfLaboratorySchema = z.object({
  eyebrow: bilingualTextSchema,
  title: bilingualTextSchema,
  greeting: bilingualTextSchema,
  name: text,
  role: bilingualTextSchema,
  s1: bilingualTextSchema,
  s2: bilingualTextSchema,
  s3: bilingualTextSchema,
  image: contentImageSchema.pick({ url: true, publicId: true }).optional(),
  imageAlt: bilingualTextSchema,
});

export const homepageContentSchema = z.object({
  principles: principleTuple,
  ecosystem: z.object({
    title: bilingualTextSchema,
    ramsDescription: bilingualTextSchema.optional(),
    aisDescription: bilingualTextSchema,
    puiKekalDescription: bilingualTextSchema.optional(),
  }),
  projects: z.object({
    title: bilingualTextSchema,
  }),
  headOfLaboratory: headOfLaboratorySchema.optional(),
  showHeadOfLaboratoryOnHomepage: z.boolean().default(false),
  showWhoWeAreOnHomepage: z.boolean().default(false),
  showEcosystemOnHomepage: z.boolean().default(true),
});

export const aboutContentSchema = z.object({
  hero: z.object({
    eyebrow: bilingualTextSchema,
    title: bilingualTextSchema,
    description: bilingualTextSchema,
  }),
  principles: z.object({ heading: bilingualTextSchema, items: principleTuple }),
  researchApproach: z.object({
    eyebrow: bilingualTextSchema,
    title: bilingualTextSchema,
    description: bilingualTextSchema,
  }),
  researchFocus: z.object({
    title: bilingualTextSchema,
    description: bilingualTextSchema,
    items: focusItems,
  }),
  marineContext: z.object({
    title: bilingualTextSchema,
    description: bilingualTextSchema,
  }),
  ecosystem: z.object({ title: bilingualTextSchema }),
  profile: z.object({
    title: bilingualTextSchema,
    items: z.tuple([
      z.object({ label: bilingualTextSchema, value: bilingualTextSchema }),
      z.object({ label: bilingualTextSchema, value: bilingualTextSchema }),
      z.object({ label: bilingualTextSchema, value: bilingualTextSchema }),
      z.object({ label: bilingualTextSchema, value: bilingualTextSchema }),
    ]),
  }),
  cta: z.object({
    title: bilingualTextSchema,
    description: bilingualTextSchema,
    buttonLabel: bilingualTextSchema,
  }),
});

export const contactContentSchema = z.object({
  hero: z.object({
    eyebrow: bilingualTextSchema,
    title: bilingualTextSchema,
    description: bilingualTextSchema,
  }),
  homePreview: z.object({
    eyebrow: bilingualTextSchema,
    title: bilingualTextSchema,
    description: bilingualTextSchema,
  }),
  details: z.object({
    title: bilingualTextSchema,
    email: bilingualTextSchema,
    addressLines,
    socialText: bilingualTextSchema,
  }),
  collaboration: z.object({
    title: bilingualTextSchema,
    description: bilingualTextSchema,
    buttonLabel: bilingualTextSchema,
  }),
});

export const footerContentSchema = z.object({
  description: bilingualTextSchema,
  email: bilingualTextSchema,
  socialText: bilingualTextSchema,
  addressLines,
  copyright: bilingualTextSchema,
  institution: bilingualTextSchema,
});

export const publicServiceContentSchema = z.object({
  hero: z.object({
    eyebrow: bilingualTextSchema,
    title: bilingualTextSchema,
    description: bilingualTextSchema,
  }),
  services: z.object({
    title: bilingualTextSchema,
  }),
});

export const siteContentSchemas = {
  homepage: homepageContentSchema,
  about: aboutContentSchema,
  contact: contactContentSchema,
  footer: footerContentSchema,
  "public-service": publicServiceContentSchema,
};

export type HomepageContentInput = z.infer<typeof homepageContentSchema>;
export type AboutContentInput = z.infer<typeof aboutContentSchema>;
export type ContactContentInput = z.infer<typeof contactContentSchema>;
export type FooterContentInput = z.infer<typeof footerContentSchema>;
export type PublicServiceContentInput = z.infer<
  typeof publicServiceContentSchema
>;
