import { MediaType } from "@prisma/client";

export interface ICatalogItemFilterRequest {
  searchTerm?: string;
  categoryId?: string;
  categorySlug?: string;
  mediaType?: MediaType;
  isPublished?: boolean;
}

export interface ICreateCatalogItemPayload {
  categoryId: string;
  title: string;
  slug?: string;
  mediaType?: MediaType;
  subtitle?: string;
  description?: string;
  imageUrl?: string;
  price?: number;
  buyUrl?: string;
  displayOrder?: number;
  isPublished?: boolean;
}

export interface IUpdateCatalogItemPayload {
  categoryId?: string;
  title?: string;
  slug?: string;
  mediaType?: MediaType;
  subtitle?: string;
  description?: string;
  imageUrl?: string;
  price?: number;
  buyUrl?: string;
  displayOrder?: number;
  isPublished?: boolean;
}
