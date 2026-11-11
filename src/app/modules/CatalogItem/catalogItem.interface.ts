import { MediaType } from "@prisma/client";

export interface ICatalogItemFilterRequest {
  searchTerm?: string;
  categoryId?: string;
  categorySlug?: string;
  mediaType?: MediaType;
}

export interface IAdminCatalogItemFilterRequest extends ICatalogItemFilterRequest {
  isPublished?: boolean;
}

export interface ICatalogPagination {
  page: number;
  limit: number;
}

export interface ICreateCatalogItemPayload {
  categoryId: string;
  title: string;
  slug?: string;
  itemNumber?: string | null;
  mediaType?: MediaType;
  subtitle?: string;
  description?: string;
  imageUrl?: string;
  price?: number;
  isOnSale?: boolean;
  salePrice?: number | null;
  length?: string | null;
  buyUrl?: string;
  displayOrder?: number;
  isPublished?: boolean;
}

export type IUpdateCatalogItemPayload = Partial<ICreateCatalogItemPayload>;
