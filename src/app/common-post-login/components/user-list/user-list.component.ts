import { Component, OnDestroy, OnInit } from '@angular/core';
import { User } from '../../../interface/user';
import { UserService, UserServiceError } from '../../../services/user.service';
import { Role } from '../../../model/user';
import { confirmAction, notifyError, notifySuccess } from '../../../shared/utils/notify';
import { AbstractControl, FormBuilder, FormGroup, ValidationErrors, ValidatorFn, Validators } from '@angular/forms';
import { catchError, debounceTime, distinctUntilChanged, EMPTY, forkJoin, Subject, switchMap, takeUntil, tap } from 'rxjs';
import { RegistryResponse } from '../../../model/registry-response';
import { RegistryServiceService } from '../../../services/registry-master/registry-service.service';
import { DivisionService } from '../../../services/divison/division.service';
import { Division } from '../../../model/division';
import { DistrictService } from '../../../services/district/district.service';
import { District } from '../../../model/district';
import {
  resolveRequiredLocationFields,
  USER_LOCATION_FIELDS,
  UserLocationField
} from './user-role-location.config';

/** How long to wait after the last keystroke before searching. */
const SEARCH_DEBOUNCE_MS = 300;

@Component({
  selector: 'app-user-list',
  standalone: false,
  templateUrl: './user-list.component.html',
  styleUrl: './user-list.component.css'
})
export class UserListComponent implements OnInit, OnDestroy {

  rolesList: Role[] = [];
  /** The rows of the current page only. */
  users: User[] = [];
  registries: RegistryResponse[] = [];
  divisions: Division[] = [];
  districts: District[] = [];
  searchText = '';

  // Pagination (the server does the paging, searching and counting)
  page = 1;                       // 1-based, as the pagination bar shows it
  pageSize = 10;
  readonly pageSizeOptions = [10, 25, 50];
  totalItems = 0;
  isLoading = false;
  private readonly reload$ = new Subject<void>();
  private readonly searchInput$ = new Subject<string>();
  private readonly destroy$ = new Subject<void>();
  isSaving = false;
  /** false: the user list. true: the add/edit form. The two are never shown together. */
  showForm = false;
  submissionMessage = '';
  submissionMessageType: 'success' | 'danger' | '' = '';
  /** Temporary password of the user just created. The backend returns it only once, so show it now. */
  createdUserCredentials: { username: string; temporaryPassword: string } | null = null;
  passwordCopied = false;
  readonly userForm: FormGroup;
  private visibleLocationFields = new Set<UserLocationField>();

  constructor(
    private fb: FormBuilder,
    private userService: UserService,
    private registryService: RegistryServiceService,
    private divisionService: DivisionService,
    private districtService: DistrictService
  ) {
    this.userForm = this.fb.group({
      id: [null as number | null],
      username: ['', [Validators.required, Validators.maxLength(20)]],
      email: ['', [Validators.required, Validators.email, Validators.maxLength(50)]],
      isFirstTimeLogin: [true],
      roles: [[], [this.minArrayLengthValidator(1)]],
      registryId: [{ value: null as number | null, disabled: true }],
      divisionCode: [{ value: null as string | null, disabled: true }],
      districtId: [{ value: null as number | null, disabled: true }],
      userProfile: this.fb.group({
        fullName: ['', [Validators.required]],
        officeName: ['', [Validators.required]],
        officeAddress: [''],
        mobileNumber: ['', [Validators.required, Validators.pattern(/^[0-9]{10}$/)]]
      })
    });
  }

  ngOnInit(): void {
    this.listenForReloads();
    this.listenForSearch();
    this.loadUsers();
    this.loadInitialData();
    this.rolesControl.valueChanges.subscribe((roles) => {
      this.applyRoleBasedLocationRules(roles ?? []);
      this.clearSubmissionMessage();
    });
    this.applyRoleBasedLocationRules(this.rolesControl.value ?? []);
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  get rolesControl(): AbstractControl<string[]> {
    return this.userForm.get('roles') as AbstractControl<string[]>;
  }

  saveUser(): void {
    this.clearSubmissionMessage();
    this.clearServerErrors();
    this.dismissCredentials();

    if (this.userForm.invalid) {
      this.userForm.markAllAsTouched();
      return;
    }

    const payload = this.buildSubmissionPayload();
    const request$ = payload.id
      ? this.userService.updateUser(payload.id, payload)
      : this.userService.createUser(payload);

    this.isSaving = true;
    request$.subscribe({
      next: (savedUser: User) => {
        this.isSaving = false;
        this.resetForm();
        this.showForm = false;   // back to the list, where the success message and temporary password show
        this.submissionMessageType = 'success';
        this.submissionMessage = payload.id ? 'User updated successfully.' : 'User saved successfully.';
        if (!payload.id && savedUser?.temporaryPassword) {
          this.createdUserCredentials = {
            username: savedUser.username,
            temporaryPassword: savedUser.temporaryPassword
          };
        }
        this.loadUsers();
      },
      error: (error: UserServiceError) => {
        this.isSaving = false;
        this.handleSubmissionError(error);
      }
    });
  }

  copyTemporaryPassword(): void {
    const password = this.createdUserCredentials?.temporaryPassword;
    if (!password || !navigator.clipboard) {
      return;
    }
    navigator.clipboard.writeText(password)
      .then(() => this.passwordCopied = true)
      .catch((error) => console.error('Could not copy the temporary password', error));
  }

  dismissCredentials(): void {
    this.createdUserCredentials = null;
    this.passwordCopied = false;
  }

  /** Opens an empty form to create a user. */
  openCreate(): void {
    this.resetForm();
    this.clearSubmissionMessage();
    this.dismissCredentials();
    this.showForm = true;
  }

  dismissMessage(): void {
    this.clearSubmissionMessage();
  }

  editUser(user: User): void {
    const formValue = {
      id: user.id,
      username: user.username,
      email: user.email,
      isFirstTimeLogin: user.isFirstTimeLogin ?? true,
      roles: user.roles ?? [],
      registryId: user.registryId ?? null,
      districtId: user.districtId ?? null,
      divisionCode: user.divisionCode ?? null,
      userProfile: {
        fullName: user.userProfile?.fullName ?? '',
        officeName: user.userProfile?.officeName ?? '',
        officeAddress: user.userProfile?.officeAddress ?? '',
        mobileNumber: user.userProfile?.mobileNumber ?? ''
      }
    };

    this.userForm.reset(formValue, { emitEvent: false });
    this.applyRoleBasedLocationRules(formValue.roles);
    this.clearSubmissionMessage();
    this.clearServerErrors();
    this.dismissCredentials();
    this.showForm = true;
  }

  deleteUser(id: number): void {
    void confirmAction({
      title: 'Delete this user?',
      text: 'This cannot be undone.',
      confirmText: 'Yes, delete',
      danger: true
    }).then((yes) => {
      if (!yes) {
        return;
      }
      this.userService.deleteUser(id).subscribe({
        next: () => {
          this.loadUsers();
          notifySuccess('User deleted.');
        },
        error: err => {
          console.error('Error deleting user', err);
          notifyError('The user could not be deleted. They may still be linked to other records.');
        }
      });
    });
  }

  isActive(user: User): boolean {
    return user.active !== false;
  }

  /** Switches a user on or off after a confirmation. */
  toggleActive(user: User): void {
    if (user.id == null) {
      return;
    }
    const id = user.id;
    const turnOn = !this.isActive(user);
    const name = user.userProfile?.fullName || user.username;

    void confirmAction({
      title: turnOn ? `Activate "${name}"?` : `Deactivate "${name}"?`,
      text: turnOn ? 'The user will be able to sign in again.' : 'The user will be signed out and cannot sign in until activated again.',
      confirmText: turnOn ? 'Yes, activate' : 'Yes, deactivate',
      danger: !turnOn
    }).then((yes) => {
      if (!yes) {
        return;
      }
      this.userService.setActive(id, turnOn).subscribe({
        next: (saved) => {
          this.users = this.users.map((u) => (u.id === id ? { ...u, active: saved.active ?? turnOn } : u));
          notifySuccess(turnOn ? 'User activated.' : 'User deactivated.');
        },
        error: (error: UserServiceError) => notifyError(error.message || 'Unable to change the user status.')
      });
    });
  }

  resetForm(): void {
    this.userForm.reset(this.getEmptyUser(), { emitEvent: false });
    this.applyRoleBasedLocationRules([]);
    this.userForm.markAsPristine();
    this.userForm.markAsUntouched();
    this.clearServerErrors();
  }

  private getEmptyUser(): User {
    return {
      id: undefined,
      username: '',
      email: '',
      roles: [],
      registryId: null,
      districtId: null,
      divisionCode: null,
      isFirstTimeLogin: true,
      userProfile: {
        fullName: '',
        officeName: '',
        officeAddress: '',
        mobileNumber: ''
      }
    };
  }

  isLocationFieldVisible(field: UserLocationField): boolean {
    return this.visibleLocationFields.has(field);
  }

  hasControlError(controlPath: string, errorKey?: string): boolean {
    const control = this.userForm.get(controlPath);
    if (!control || !control.touched) {
      return false;
    }

    return errorKey ? control.hasError(errorKey) : control.invalid;
  }

  cancelEdit(): void {
    this.resetForm();
    this.clearSubmissionMessage();
    this.showForm = false;
  }

  getControlErrorMessage(controlPath: string): string {
    const control = this.userForm.get(controlPath);

    if (!control?.errors) {
      return '';
    }

    if (control.errors['server']) {
      return control.errors['server'];
    }

    if (control.errors['required']) {
      switch (controlPath) {
        case 'username':
          return 'Username is required.';
        case 'email':
          return 'Email is required.';
        case 'roles':
          return 'At least one role must be selected.';
        case 'registryId':
          return 'Registry selection is required.';
        case 'divisionCode':
          return 'Division selection is required.';
        case 'districtId':
          return 'District selection is required.';
        case 'userProfile.fullName':
          return 'Full Name is required.';
        case 'userProfile.officeName':
          return 'Office Name is required.';
        case 'userProfile.mobileNumber':
          return 'Mobile Number is required.';
        default:
          return 'This field is required.';
      }
    }

    if (control.errors['email']) {
      return 'Enter a valid email address.';
    }

    if (control.errors['pattern'] && controlPath === 'userProfile.mobileNumber') {
      return 'Mobile Number must be exactly 10 digits.';
    }

    if (control.errors['maxlength']) {
      return `Maximum ${control.errors['maxlength'].requiredLength} characters allowed.`;
    }

    if (control.errors['minArrayLength']) {
      return 'At least one role must be selected.';
    }

    return 'Invalid value.';
  }

  /** Loads the drop-down data for the form (the users themselves come page by page, see loadUsers). */
  private loadInitialData(): void {
    forkJoin({
      roles: this.userService.getRoles(),
      registries: this.registryService.getAll(),
      divisions: this.divisionService.getAllDivisions(),
      districts: this.districtService.getAll()
    }).subscribe({
      next: ({ roles, registries, divisions, districts }) => {
        this.rolesList = roles;
        this.registries = registries;
        this.divisions = divisions ?? [];
        this.districts = districts ?? [];
      },
      error: (error) => {
        console.error('Failed to load user management data', error);
        this.submissionMessageType = 'danger';
        this.submissionMessage = 'Unable to load user management data. Please refresh and try again.';
      }
    });
  }

  /** Asks for the current page again (same page, size and search). */
  private loadUsers(): void {
    this.reload$.next();
  }

  /**
   * Reload requests go through one pipeline, so a newer request cancels an older one still in flight
   * (typing quickly or clicking pages quickly can never show stale rows).
   */
  private listenForReloads(): void {
    this.reload$.pipe(
      tap(() => this.isLoading = true),
      switchMap(() => this.userService.getUsersPage(this.page - 1, this.pageSize, this.searchText).pipe(
        catchError((error) => {
          console.error('Failed to load users', error);
          this.isLoading = false;
          this.submissionMessageType = 'danger';
          this.submissionMessage = 'Unable to load the user list right now.';
          return EMPTY;
        })
      )),
      takeUntil(this.destroy$)
    ).subscribe((result) => {
      this.isLoading = false;

      // The page we asked for no longer exists (e.g. the last user on it was deleted): go back one.
      if (result.content.length === 0 && result.totalElements > 0 && this.page > 1) {
        this.page = Math.max(1, result.totalPages);
        this.loadUsers();
        return;
      }

      this.users = result.content;
      this.totalItems = result.totalElements;
    });
  }

  /** Waits for a pause in typing before searching, and starts again from page 1. */
  private listenForSearch(): void {
    this.searchInput$.pipe(
      debounceTime(SEARCH_DEBOUNCE_MS),
      distinctUntilChanged(),
      takeUntil(this.destroy$)
    ).subscribe(() => {
      this.page = 1;
      this.loadUsers();
    });
  }

  trackByUserId(_: number, user: User): number | undefined {
    return user.id;
  }

  onSearchChange(text: string): void {
    this.searchText = text;
    this.searchInput$.next(text.trim());
  }

  onPageChanged(page: number): void {
    this.page = page;
    this.loadUsers();
  }

  onPageSizeChanged(size: number): void {
    this.pageSize = size;
    this.page = 1;
    this.loadUsers();
  }

  private applyRoleBasedLocationRules(roles: string[]): void {
    this.visibleLocationFields = resolveRequiredLocationFields(roles);

    USER_LOCATION_FIELDS.forEach((field) => {
      const control = this.userForm.get(field);
      if (!control) {
        return;
      }

      if (this.visibleLocationFields.has(field)) {
        control.enable({ emitEvent: false });
        control.setValidators([Validators.required]);
      } else {
        control.reset(null, { emitEvent: false });
        control.clearValidators();
        control.disable({ emitEvent: false });
      }

      control.updateValueAndValidity({ emitEvent: false });
    });
  }

  private buildSubmissionPayload(): User {
    const rawValue = this.userForm.getRawValue() as User;
    const requiredFields = resolveRequiredLocationFields(rawValue.roles);

    return {
      ...rawValue,
      registryId: requiredFields.has('registryId') ? rawValue.registryId ?? null : null,
      divisionCode: requiredFields.has('divisionCode') ? rawValue.divisionCode ?? null : null,
      districtId: requiredFields.has('districtId') ? rawValue.districtId ?? null : null,
      userProfile: {
        ...rawValue.userProfile!,
        fullName: rawValue.userProfile?.fullName?.trim() ?? '',
        officeName: rawValue.userProfile?.officeName?.trim() ?? '',
        officeAddress: rawValue.userProfile?.officeAddress?.trim() ?? '',
        mobileNumber: rawValue.userProfile?.mobileNumber?.trim() ?? ''
      },
      username: rawValue.username.trim(),
      email: rawValue.email.trim()
    };
  }

  private handleSubmissionError(error: UserServiceError): void {
    console.error('User form submission failed', error);
    this.submissionMessageType = 'danger';
    this.submissionMessage = error.message || 'Unable to save user details right now.';
    this.applyServerErrors(error.validationErrors);
  }

  private applyServerErrors(validationErrors?: Record<string, string>): void {
    if (!validationErrors) {
      return;
    }

    Object.entries(validationErrors).forEach(([path, message]) => {
      const control = this.userForm.get(path);
      if (!control) {
        return;
      }

      control.setErrors({ ...(control.errors ?? {}), server: message });
      control.markAsTouched();
    });
  }

  private clearServerErrors(): void {
    this.clearServerErrorRecursively(this.userForm);
  }

  private clearServerErrorRecursively(control: AbstractControl): void {
    if (control instanceof FormGroup) {
      Object.values(control.controls).forEach((childControl) => this.clearServerErrorRecursively(childControl));
      return;
    }

    if (!control.errors?.['server']) {
      return;
    }

    const { server, ...remainingErrors } = control.errors;
    void server;
    control.setErrors(Object.keys(remainingErrors).length ? remainingErrors : null);
  }

  private clearSubmissionMessage(): void {
    this.submissionMessage = '';
    this.submissionMessageType = '';
  }

  private minArrayLengthValidator(minLength: number): ValidatorFn {
    return (control: AbstractControl): ValidationErrors | null => {
      const value = control.value;
      return Array.isArray(value) && value.length >= minLength
        ? null
        : { minArrayLength: { requiredLength: minLength } };
    };
  }

}

