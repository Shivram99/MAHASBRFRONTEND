import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { BehaviorSubject, catchError, map, Observable, of, throwError } from 'rxjs';
import { MstMenu } from '../model/mst-menu';
import { environment } from '../../environments/environment';
import { Menu } from '../interface/menu';
import { ApiResponse } from '../interface/api-response';
import { MenuDTO } from '../interface/menu-dto';
import { AuthService } from './auth.service';
import { notifyError } from '../shared/utils/notify';

@Injectable({
  providedIn: 'root'
})
export class MenuService {
   private menuSubject = new BehaviorSubject<MenuDTO[]>([]);
  menus$ = this.menuSubject.asObservable();
   apiUrl: String = "";
  private menuLoadErrorShown = false;
    constructor(private http: HttpClient, private authService: AuthService) {
      this.apiUrl = environment.apiUrl;
    }
  
  //private apiUrl = 'http://localhost:8085/MAHASBR/developer';
/** ============================
   *  GET ALL MENUS
   *  ============================ */
  getAllMenus(): Observable<Menu[]> {
    return this.http.get<ApiResponse<Menu[]>>(`${this.apiUrl}/citizenSearch/menus`).pipe(
      map(res => res.data),
      catchError(err => {
        console.error('Failed to fetch menus', err);
        return throwError(() => err);
      })
    );
  }

  /** ============================
   *  GET MENU BY ID
   *  ============================ */
  getMenuById(id: number): Observable<Menu> {
    return this.http.get<ApiResponse<Menu>>(`${this.apiUrl}/citizenSearch/menus/${id}`).pipe(
      map(res => res.data),
      catchError(err => throwError(() => err))
    );
  }

  /** ============================
   *  CREATE MENU
   *  ============================ */
  // createMenu(payload: Menu): Observable<Menu> {
  //   return this.http.post<ApiResponse<Menu>>(`${this.apiUrl}/citizenSearch/menus`, payload).pipe(
  //     map(res => res.data),
  //     catchError(err => throwError(() => err))
  //   );
  // }

  createMenu(payload: Partial<Menu>): Observable<Menu> {
  return this.http.post<ApiResponse<Menu>>(`${this.apiUrl}/citizenSearch/menus`, payload).pipe(
    map(res => res.data)
  );
}


  /** ============================
   *  UPDATE MENU
   *  ============================ */
  // updateMenu(id: number, payload: Menu): Observable<Menu> {
  //   return this.http.put<ApiResponse<Menu>>(`${this.apiUrl}/citizenSearch/menus/${id}`, payload).pipe(
  //     map(res => res.data),
  //     catchError(err => throwError(() => err))
  //   );
  // }
  updateMenu(id: number, payload: Partial<Menu>): Observable<Menu> {
  return this.http.put<ApiResponse<Menu>>(`${this.apiUrl}/citizenSearch/menus/${id}`, payload).pipe(
    map(res => res.data)
  );
}

  /** ============================
   *  DELETE MENU
   *  ============================ */
  deleteMenu(id: number): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/citizenSearch/menus/${id}`).pipe(
      catchError(err => throwError(() => err))
    );
  }

  /** ============================
   *  ACTIVATE MENU
   *  ============================ */
  activate(id: number): Observable<void> {
    return this.http.put<void>(`${this.apiUrl}/citizenSearch/menus/${id}/activate`, {}).pipe(
      catchError(err => throwError(() => err))
    );
  }

  /** ============================
   *  DEACTIVATE MENU
   *  ============================ */
  deactivate(id: number): Observable<void> {
    return this.http.put<void>(`${this.apiUrl}/citizenSearch/menus/${id}/deactivate`, {}).pipe(
      catchError(err => throwError(() => err))
    );
  }
   loadMyMenus(): void {
    if (!this.authService.isAuthenticated()) {
      this.menuSubject.next([]);
      return;
    }

    this.http.get<ApiResponse<MenuDTO[]>>(
      `${this.apiUrl}/citizenSearch/menus/my`
    ).pipe(
      map((res) => res.data ?? []),
      catchError((error: HttpErrorResponse) => {
        this.menuSubject.next([]);
        this.notifyMenuLoadFailed(error);
        return of([]);
      })
    ).subscribe((menus) => {
      this.menuLoadErrorShown = false;
      this.menuSubject.next(menus);
    });
  }

  /** Tells the user the menu could not be loaded (once, until a load succeeds again). */
  private notifyMenuLoadFailed(error: HttpErrorResponse): void {
    // A 401 already sends the user to the login page, so no extra popup there.
    if (error.status === 401 || this.menuLoadErrorShown) {
      return;
    }

    this.menuLoadErrorShown = true;
    console.error('Failed to load menus', error);
    const reason = error.status === 0 || error.status >= 500
      ? 'The server is not reachable right now.'
      : 'You may not have access to any menu.';
    void notifyError(`Unable to load the menu. ${reason} Please refresh the page or try again later.`, 'Menu not loaded');
  }
}
