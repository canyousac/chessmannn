import { z } from "zod";
import { CSV_DATASETS } from "@/lib/interoperability";

export const interopFormatSchema = z.enum(["trf", "trfx", "json", "csv", "uscf", "ecf"]);
export const csvDatasetSchema = z.enum(CSV_DATASETS);

export const exportRequestSchema = z.object({
  slug: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Invalid tournament slug"),
  format: interopFormatSchema,
  datasets: z.array(csvDatasetSchema).max(CSV_DATASETS.length).optional(),
  filenameStem: z.string().min(1).max(120).optional(),
});
export type ExportRequest = z.infer<typeof exportRequestSchema>;

/** Uploaded documents are capped so a bad file cannot exhaust the worker. */
export const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024;

export const documentInputSchema = z.object({
  format: interopFormatSchema,
  content: z.string().min(1).max(MAX_DOCUMENT_BYTES),
  filename: z.string().max(255).optional(),
});
export type DocumentInput = z.infer<typeof documentInputSchema>;
