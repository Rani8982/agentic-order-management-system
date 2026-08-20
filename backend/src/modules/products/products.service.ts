import { Prisma, type Product } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { NotFoundError } from '../../lib/errors';
import type { CreateProductInput, ListProductsQuery, UpdateProductInput } from './products.schema';

export interface Paginated<T> {
  data: T[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

const SORT_MAP: Record<ListProductsQuery['sort'], Prisma.ProductOrderByWithRelationInput> = {
  newest: { createdAt: 'desc' },
  price_asc: { price: 'asc' },
  price_desc: { price: 'desc' },
  name_asc: { name: 'asc' },
};

export function buildProductWhere(query: ListProductsQuery): Prisma.ProductWhereInput {
  const where: Prisma.ProductWhereInput = {};

  if (!query.includeInactive) {
    where.isActive = true;
  }

  if (query.search) {
    where.OR = [
      { name: { contains: query.search, mode: 'insensitive' } },
      { description: { contains: query.search, mode: 'insensitive' } },
      { sku: { contains: query.search, mode: 'insensitive' } },
      { category: { contains: query.search, mode: 'insensitive' } },
    ];
  }

  if (query.category) {
    where.category = { equals: query.category, mode: 'insensitive' };
  }

  if (query.minPrice !== undefined || query.maxPrice !== undefined) {
    where.price = {
      ...(query.minPrice !== undefined ? { gte: new Prisma.Decimal(query.minPrice) } : {}),
      ...(query.maxPrice !== undefined ? { lte: new Prisma.Decimal(query.maxPrice) } : {}),
    };
  }

  if (query.inStock) {
    where.stock = { gt: 0 };
  }

  return where;
}

export async function listProducts(query: ListProductsQuery): Promise<Paginated<Product>> {
  const where = buildProductWhere(query);
  const skip = (query.page - 1) * query.limit;

  const [data, total] = await prisma.$transaction([
    prisma.product.findMany({
      where,
      orderBy: SORT_MAP[query.sort],
      skip,
      take: query.limit,
    }),
    prisma.product.count({ where }),
  ]);

  return {
    data,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
  };
}

export async function getProductById(id: string): Promise<Product> {
  const product = await prisma.product.findUnique({ where: { id } });
  if (!product) throw new NotFoundError('Product');
  return product;
}

export async function getProductBySku(sku: string): Promise<Product> {
  const product = await prisma.product.findUnique({ where: { sku: sku.toUpperCase() } });
  if (!product) throw new NotFoundError('Product');
  return product;
}

export async function listCategories(): Promise<string[]> {
  const rows = await prisma.product.findMany({
    where: { isActive: true },
    distinct: ['category'],
    select: { category: true },
    orderBy: { category: 'asc' },
  });
  return rows.map((row) => row.category);
}

export async function createProduct(input: CreateProductInput): Promise<Product> {
  // A duplicate SKU surfaces as Prisma P2002 and is mapped to a 409 by the
  // error middleware.
  return prisma.product.create({
    data: { ...input, price: new Prisma.Decimal(input.price) },
  });
}

export async function updateProduct(id: string, input: UpdateProductInput): Promise<Product> {
  await getProductById(id);

  const data: Prisma.ProductUpdateInput = { ...input };
  if (input.price !== undefined) {
    data.price = new Prisma.Decimal(input.price);
  }

  return prisma.product.update({ where: { id }, data });
}

/**
 * Soft delete. Order items reference products with onDelete: Restrict, so a
 * hard delete would either fail or destroy purchase history — deactivating
 * hides the product from the catalog while keeping past orders intact.
 */
export async function deactivateProduct(id: string): Promise<Product> {
  await getProductById(id);
  return prisma.product.update({ where: { id }, data: { isActive: false } });
}
