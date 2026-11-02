import { SubdivisionType } from "@prisma/client";

export interface ICategoryFilterRequest {
  searchTerm?: string;
  subdivision?: SubdivisionType;
}

export interface ICreateCategoryPayload {
  name: string;
  slug?: string;
  subdivision: SubdivisionType;
  subtitle?: string;
  description: string;
  imageUrl?: string;
  displayOrder?: number;
}

export interface IUpdateCategoryPayload {
  name?: string;
  slug?: string;
  subdivision?: SubdivisionType;
  subtitle?: string;
  description?: string;
  imageUrl?: string;
  displayOrder?: number;
}
