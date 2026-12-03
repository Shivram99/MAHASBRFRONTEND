import { Injectable } from '@angular/core';
import { environment } from '../../environments/environment';
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { PageResponse } from '../interface/page-response';
import { User } from '../interface/user';
import { catchError, Observable, throwError } from 'rxjs';
import { Role } from '../model/user';
import { ApiResponse } from '../interface/api-response';

export interface UserServiceError {
  message: string;
  status: number;
  validationErrors?: Record<string, string>;
}

@Injectable({
  providedIn: 'root'
})
export class UserService {
 private apiUrl = `${environment.apiUrl}/api/users`;

  constructor(private http: HttpClient) {}


  /** One page of users. `page` starts at 0. An empty search returns everyone. */
  getUsersPage(page: number, size: number, search = ''): Observable<PageResponse<User>> {
    let params = new HttpParams().set('page', page).set('size', size);
    if (search.trim()) {
      params = params.set('search', search.trim());
    }
    return this.http.get<PageResponse<User>>(`${this.apiUrl}/page`, { params });
  }

  // Get user by ID
  getUserById(id: number): Observable<User> {
    return this.http.get<User>(`${this.apiUrl}/${id}`)
      .pipe(
        catchError(this.handleError)
      );
  }

  // Create a new user
  createUser(user: User): Observable<User> {
    return this.http.post<User>(this.apiUrl, user)
      .pipe(
        catchError(this.handleError)
      );
  }

  // Update an existing user
  updateUser(id: number, user: User): Observable<User> {
    return this.http.put<User>(`${this.apiUrl}/${id}`, user)
      .pipe(
        catchError(this.handleError)
      );
  }

  // Delete a user
  deleteUser(id: number): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/${id}`)
      .pipe(
        catchError(this.handleError)
      );
  }

  // Switch a user on or off (a deactivated user cannot sign in)
  setActive(id: number, active: boolean): Observable<User> {
    return this.http.put<User>(`${this.apiUrl}/${id}/${active ? 'activate' : 'deactivate'}`, {})
      .pipe(
        catchError(this.handleError)
      );
  }

  // Centralized error handling
  private handleError(error: HttpErrorResponse) {
    console.error('UserService error:', error);
    const apiError = error.error as ApiResponse<Record<string, string>> | string | null;
    const message = typeof apiError === 'string'
      ? apiError
      : apiError?.message || error.message || 'Server error';
    const validationErrors = typeof apiError === 'object' && apiError !== null ? apiError.data : undefined;

    return throwError((): UserServiceError => ({
      message,
      status: error.status,
      validationErrors
    }));
  }

   getRoles(): Observable<Role[]> {
    return this.http.get<Role[]>(`${this.apiUrl}/role`);
  }
}
