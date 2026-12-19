import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { buildMeta, type PaginationMeta } from '../../../shared/pagination';

export { PaginationQueryDto as BasePaginationDto } from '../../../shared/pagination';

export interface PaginationOptions {
  page: number;
  limit: number;
}

export interface PaginationResult<T> {
  items: T[];
  meta: PaginationMeta;
}

export function paginate<T>(
  items: T[],
  { page, limit }: PaginationOptions,
): PaginationResult<T> {
  const start = (page - 1) * limit;
  return {
    items: items.slice(start, start + limit),
    meta: buildMeta(items.length, page, limit),
  };
}

export async function paginateQuery<T extends ObjectLiteral>(
  queryBuilder: SelectQueryBuilder<T>,
  { page, limit }: PaginationOptions,
): Promise<PaginationResult<T>> {
  const total = await queryBuilder.getCount();
  const items = await queryBuilder
    .skip((page - 1) * limit)
    .take(limit)
    .getMany();
  return { items, meta: buildMeta(total, page, limit) };
}
