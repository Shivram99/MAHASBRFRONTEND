import {
  HttpContextToken,
  HttpErrorResponse,
  HttpEvent,
  HttpHandler,
  HttpInterceptor,
  HttpRequest,
} from '@angular/common/http';
import { Injectable, Injector } from '@angular/core';
import { catchError, Observable, switchMap, throwError } from 'rxjs';
import { AuthService } from './services/auth.service';
import { TokenStorageService } from './services/token-storage.service';

export const SKIP_AUTH_REDIRECT = new HttpContextToken<boolean>(() => false);

@Injectable({
  providedIn: 'root',
})
export class AuthInterceptor implements HttpInterceptor {
  constructor(
    private tokenStorage: TokenStorageService,
    private injector: Injector
  ) {}

  intercept(
    req: HttpRequest<any>,
    next: HttpHandler
  ): Observable<HttpEvent<any>> {
    return this.send(req, next, this.tokenStorage.getToken(), false);
  }

  private send(
    req: HttpRequest<any>,
    next: HttpHandler,
    token: string | null,
    isRetry: boolean
  ): Observable<HttpEvent<any>> {
    const isAuthEndpoint = /\/api\/auth\/(signin|refresh|logout)/.test(req.url);
    const skipAuthRedirect = req.context.get(SKIP_AUTH_REDIRECT);

    const request = token
      ? req.clone({
          setHeaders: {
            Authorization: `Bearer ${token}`
          }
        })
      : req;

    return next.handle(request).pipe(
      catchError((error: HttpErrorResponse) => {
        // The access token is short-lived (15 min). A 401 usually just means it expired, so renew it
        // once with the HttpOnly refresh cookie and replay the request. The user never notices.
        if (error.status === 401 && token && !isAuthEndpoint && !isRetry) {
          return this.injector.get(AuthService).refreshAccessToken().pipe(
            switchMap((newToken) => this.send(req, next, newToken, true)),
            catchError((refreshError: HttpErrorResponse) => {
              if (refreshError.status === 401 && !skipAuthRedirect) {
                // The refresh cookie is gone or expired too: the session is really over.
                this.injector.get(AuthService).handleInvalidSession('login');
              }
              // Hand the callers the original 401 (skipAuthRedirect callers end the session themselves).
              return throwError(() => (refreshError.status === 401 ? error : refreshError));
            })
          );
        }

        if (error.status === 401 && token && !isAuthEndpoint && !skipAuthRedirect) {
          // A freshly renewed token was rejected as well.
          this.injector.get(AuthService).handleInvalidSession('login');
        }

        // A server error (5xx) or a dropped connection is not a sign the session is invalid, so the
        // user stays logged in. Only a 401 (above) ends the session.

        if (error.status === 403 && error.error?.code === AuthService.PASSWORD_CHANGE_REQUIRED) {
          // The backend blocks everything except change-password until the temporary password is changed.
          const authService = this.injector.get(AuthService);
          authService.markPasswordChangeRequired();
          void authService.navigateToChangePassword();
        } else if (error.status === 403 && !skipAuthRedirect && !isAuthEndpoint) {
          void this.injector.get(AuthService).navigateToUnauthorized();
        }

        return throwError(() => error);
      })
    );
  }
}
