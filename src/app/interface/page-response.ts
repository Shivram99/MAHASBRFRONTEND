/** One page of a list, as returned by the backend's paginated endpoints. */
export interface PageResponse<T> {
  content: T[];
  /** Page index, starting at 0. */
  number: number;
  size: number;
  totalElements: number;
  totalPages: number;
  first: boolean;
  last: boolean;
  empty: boolean;
}
