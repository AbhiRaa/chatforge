import { z } from 'zod';

export const ProductImageSchema = z.object({
  id: z.string(),
  url: z.string().url(),
  alt: z.string().default(''),
});
export type ProductImage = z.infer<typeof ProductImageSchema>;

export const ProductVariantSchema = z.object({
  id: z.string(),
  name: z.string(),
  sku: z.string().default(''),
  price: z.number(),
  regularPrice: z.number().optional(),
  salePrice: z.number().optional(),
  stockStatus: z.enum(['in_stock', 'out_of_stock', 'on_backorder']),
  stockQuantity: z.number().nullable().default(null),
  attributes: z.record(z.string()).default({}),
});
export type ProductVariant = z.infer<typeof ProductVariantSchema>;

export const ProductSchema = z.object({
  id: z.string(),
  sourceId: z.string(),
  name: z.string(),
  slug: z.string(),
  type: z.enum(['simple', 'variable', 'grouped', 'external']),
  description: z.string().default(''),
  shortDescription: z.string().default(''),
  sku: z.string().default(''),
  price: z.number(),
  regularPrice: z.number().optional(),
  salePrice: z.number().optional(),
  priceHtml: z.string().default(''),
  onSale: z.boolean().default(false),
  stockStatus: z.enum(['in_stock', 'out_of_stock', 'on_backorder']),
  stockQuantity: z.number().nullable().default(null),
  categories: z.array(z.object({ id: z.string(), name: z.string(), slug: z.string() })).default([]),
  images: z.array(ProductImageSchema).default([]),
  variants: z.array(ProductVariantSchema).default([]),
  attributes: z.record(z.union([z.string(), z.array(z.string())])).default({}),
  weight: z.string().default(''),
  dimensions: z
    .object({
      length: z.string().default(''),
      width: z.string().default(''),
      height: z.string().default(''),
    })
    .default({}),
  metadata: z.record(z.unknown()).default({}),
  sourceUrl: z.string().url().optional(),
  updatedAt: z.string().optional(),
});
export type Product = z.infer<typeof ProductSchema>;

export const CategorySchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  parentId: z.string().nullable().default(null),
  description: z.string().default(''),
  count: z.number().default(0),
});
export type Category = z.infer<typeof CategorySchema>;

export const PaginatedResultSchema = <T extends z.ZodTypeAny>(itemSchema: T) =>
  z.object({
    items: z.array(itemSchema),
    total: z.number(),
    page: z.number(),
    perPage: z.number(),
    totalPages: z.number(),
  });

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  perPage: number;
  totalPages: number;
}
