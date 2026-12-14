import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { forkJoin, Subscription, timer } from 'rxjs';
import { RegistryApiAuthConfig, RegistryApiAuthConfigRequest } from '../../../interface/registry-api-auth-config';
import { RegistryResponse } from '../../../model/registry-response';
import { RegistryApiAuthService } from '../../../services/RegistryApiAuthhConfi/registry-api-auth.service';
import { RegistryServiceService } from '../../../services/registry-master/registry-service.service';
import { confirmAction } from '../../../shared/utils/notify';

@Component({
  selector: 'app-registry-api-settings',
  standalone: false,
  templateUrl: './registry-api-settings.component.html',
  styleUrl: './registry-api-settings.component.css'
})
export class RegistryApiSettingsComponent implements OnInit, OnDestroy {

  apis: RegistryApiAuthConfig[] = [];
  registries: RegistryResponse[] = [];
  form: FormGroup;
  editingId: number | null = null;
  editingPasswordSet = false;
  showForm = false;
  isSaving = false;
  busyId: number | null = null;
  search = '';
  message = '';
  messageType: 'success' | 'danger' | '' = '';

  private poll?: Subscription;

  constructor(
    private fb: FormBuilder,
    private apiService: RegistryApiAuthService,
    private registryService: RegistryServiceService
  ) {
    this.form = this.fb.group({
      serviceName: ['', Validators.required],
      serviceNameCode: ['', [Validators.required, Validators.pattern(/^[A-Za-z0-9_-]+$/)]],
      registryId: [null as number | null, Validators.required],
      authType: ['TOKEN', Validators.required],
      authUrl: ['', [Validators.required, Validators.pattern(/^https?:\/\/\S+$/)]],
      authUrlMethod: ['POST', Validators.required],
      dateFromField: ['FromDate', [Validators.required, Validators.pattern(/^[A-Za-z_][A-Za-z0-9_]*$/)]],
      dateToField: ['ToDate', [Validators.required, Validators.pattern(/^[A-Za-z_][A-Za-z0-9_]*$/)]],
      dateFormat: ['yyyy-MM-dd', Validators.required],
      skipSslVerify: [false],
      username: ['', Validators.required],
      password: [''],
      apiData: ['', [Validators.required, Validators.pattern(/^https?:\/\/\S+$/)]],
      apiDataMethod: ['POST', Validators.required],
      syncFromDate: ['2015-01-01'],
      // MCA only
      apiKey: [''],
      privateKey: [''],
      mcaDataType: ['company master'],
      mcaStates: ['Maharashtra'],
      mcaPageLimit: [5000]
    });
  }

  editingApiKeySet = false;
  editingPrivateKeySet = false;

  get isBasic(): boolean {
    return this.form.get('authType')?.value === 'BASIC';
  }

  get isMca(): boolean {
    return this.form.get('authType')?.value === 'MCA';
  }

  /** BASIC APIs have no separate login call, so the login URL/method are not needed. */
  onAuthTypeChange(): void {
    const authUrl = this.form.get('authUrl');
    if (this.isBasic) {
      authUrl?.clearValidators();
    } else {
      authUrl?.setValidators([Validators.required, Validators.pattern(/^https?:\/\/\S+$/)]);
    }
    authUrl?.updateValueAndValidity();

    const apiKey = this.form.get('apiKey');
    const pageLimit = this.form.get('mcaPageLimit');
    if (this.isMca) {
      // The key is only mandatory when none is stored yet.
      apiKey?.setValidators(this.editingApiKeySet ? [] : [Validators.required]);
      pageLimit?.setValidators([Validators.required, Validators.min(1), Validators.max(5000)]);
    } else {
      apiKey?.clearValidators();
      pageLimit?.clearValidators();
    }
    apiKey?.updateValueAndValidity();
    pageLimit?.updateValueAndValidity();
  }

  /** Fills in the settings for the MCA CDM Enterprise API. */
  applyMcaPreset(): void {
    this.form.patchValue({
      authType: 'MCA',
      authUrl: 'https://mcacdm.nic.in/cdm_iop/api/v1/auth/login',
      authUrlMethod: 'POST',
      apiData: 'https://mcacdm.nic.in/cdm_iop/api/v1/bulk',
      apiDataMethod: 'POST',
      dateFromField: 'from_date',
      dateToField: 'to_date',
      dateFormat: 'yyyy-MM-dd',
      mcaDataType: 'company master',
      mcaStates: 'Maharashtra',
      mcaPageLimit: 5000
    });
    this.onAuthTypeChange();
  }

  /** Fills in the settings used by the MCGM API (from its documentation). */
  applyMcgmPreset(): void {
    this.form.patchValue({
      authType: 'BASIC', dateFromField: 'from_date', dateToField: 'to_date', dateFormat: 'yyyyMMdd'
    });
    this.onAuthTypeChange();
  }

  ngOnInit(): void {
    forkJoin({ apis: this.apiService.getAll(), registries: this.registryService.getAll() }).subscribe({
      next: ({ apis, registries }) => {
        this.apis = apis;
        this.registries = registries;
        this.updatePolling();
      },
      error: (error) => this.fail(error, 'Unable to load the registry API settings.')
    });
  }

  ngOnDestroy(): void {
    this.poll?.unsubscribe();
  }

  get anyRunning(): boolean {
    return this.apis.some((api) => api.running);
  }

  get activeCount(): number {
    return this.apis.filter((api) => api.active).length;
  }

  get runningCount(): number {
    return this.apis.filter((api) => api.running).length;
  }

  /** The list narrowed by the search box (registry, API name or code). */
  get filteredApis(): RegistryApiAuthConfig[] {
    const term = this.search.trim().toLowerCase();
    if (!term) {
      return this.apis;
    }
    return this.apis.filter((api) =>
      [api.registryName, api.serviceName, api.serviceNameCode].some((value) => (value ?? '').toLowerCase().includes(term))
    );
  }

  dismissMessage(): void {
    this.clearMessage();
  }

  openCreate(): void {
    this.editingId = null;
    this.editingPasswordSet = false;
    this.editingApiKeySet = false;
    this.editingPrivateKeySet = false;
    this.form.reset({
      authType: 'TOKEN', authUrlMethod: 'POST', apiDataMethod: 'POST', syncFromDate: '2015-01-01',
      dateFromField: 'FromDate', dateToField: 'ToDate', dateFormat: 'yyyy-MM-dd', skipSslVerify: false,
      apiKey: '', privateKey: '', mcaDataType: 'company master', mcaStates: 'Maharashtra', mcaPageLimit: 5000
    });
    this.onAuthTypeChange();
    this.form.get('password')?.setValidators(Validators.required);
    this.form.get('password')?.updateValueAndValidity();
    this.form.get('serviceNameCode')?.enable();
    this.showForm = true;
    this.clearMessage();
  }

  openEdit(api: RegistryApiAuthConfig): void {
    this.editingId = api.id ?? null;
    this.editingPasswordSet = !!api.passwordSet;
    this.editingApiKeySet = !!api.apiKeySet;
    this.editingPrivateKeySet = !!api.privateKeySet;
    this.form.reset({
      serviceName: api.serviceName,
      serviceNameCode: api.serviceNameCode,
      registryId: api.registryId,
      authType: api.authType || 'TOKEN',
      authUrl: api.authUrl ?? '',
      authUrlMethod: api.authUrlMethod || 'POST',
      dateFromField: api.dateFromField || 'FromDate',
      dateToField: api.dateToField || 'ToDate',
      dateFormat: api.dateFormat || 'yyyy-MM-dd',
      skipSslVerify: !!api.skipSslVerify,
      username: api.username,
      password: '',
      apiData: api.apiData,
      apiDataMethod: api.apiDataMethod || 'POST',
      syncFromDate: api.syncFromDate ?? '2015-01-01',
      apiKey: '',
      privateKey: '',
      mcaDataType: api.mcaDataType || 'company master',
      mcaStates: api.mcaStates || 'Maharashtra',
      mcaPageLimit: api.mcaPageLimit ?? 5000
    });
    this.onAuthTypeChange();
    this.form.get('password')?.clearValidators();
    this.form.get('password')?.updateValueAndValidity();
    this.showForm = true;
    this.clearMessage();
  }

  cancelForm(): void {
    this.showForm = false;
    this.editingId = null;
  }

  save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const current = this.editingId !== null ? this.apis.find((a) => a.id === this.editingId) : undefined;
    const request: RegistryApiAuthConfigRequest = {
      ...this.form.getRawValue(),
      active: current?.active ?? false   // new APIs start switched off
    };

    this.isSaving = true;
    const wasCreate = this.editingId === null;
    const call$ = this.editingId !== null
      ? this.apiService.update(this.editingId, request)
      : this.apiService.create(request);
    call$.subscribe({
      next: (saved) => {
        this.isSaving = false;
        this.replaceOrAdd(saved);
        this.showForm = false;
        this.editingId = null;
        this.succeed(wasCreate ? 'Saved. Switch it on when you are ready.' : 'Updated.');
      },
      error: (error) => {
        this.isSaving = false;
        this.fail(error, 'Unable to save.');
      }
    });
  }

  toggleActive(api: RegistryApiAuthConfig): void {
    if (api.id == null) {
      return;
    }
    const id = api.id;
    const turnOn = !api.active;
    const change = () => {
      this.busyId = id;
      this.apiService.setActive(id, turnOn).subscribe({
        next: (saved) => {
          this.busyId = null;
          this.replaceOrAdd(saved);
          this.succeed(turnOn ? `${saved.serviceName} switched on.` : `${saved.serviceName} switched off.`);
        },
        error: (error) => {
          this.busyId = null;
          this.fail(error, 'Unable to change the switch.');
        }
      });
    };

    if (turnOn) {
      void confirmAction({
        title: `Switch on "${api.serviceName}"?`,
        text: 'It will be called every night.',
        confirmText: 'Yes, switch on'
      }).then((yes) => yes && change());
    } else {
      change();
    }
  }

  runNow(api: RegistryApiAuthConfig): void {
    if (api.id == null) {
      return;
    }
    const id = api.id;
    void confirmAction({
      title: `Run "${api.serviceName}" now?`,
      text: 'It fetches everything since the last sync.',
      confirmText: 'Yes, run now'
    }).then((yes) => {
      if (!yes) {
        return;
      }
      this.busyId = id;
      this.apiService.runNow(id).subscribe({
        next: (saved) => {
          this.busyId = null;
          this.replaceOrAdd({ ...saved, running: true });
          this.succeed('Sync started. This page updates as it runs.');
          this.updatePolling();
        },
        error: (error) => {
          this.busyId = null;
          this.fail(error, 'Unable to start the sync.');
        }
      });
    });
  }

  remove(api: RegistryApiAuthConfig): void {
    if (api.id == null) {
      return;
    }
    const id = api.id;
    void confirmAction({
      title: `Delete "${api.serviceName}"?`,
      text: 'Records already fetched are kept.',
      confirmText: 'Yes, delete',
      danger: true
    }).then((yes) => {
      if (!yes) {
        return;
      }
      this.apiService.delete(id).subscribe({
        next: () => {
          this.apis = this.apis.filter((a) => a.id !== id);
          this.succeed('Deleted.');
        },
        error: (error) => this.fail(error, 'Unable to delete.')
      });
    });
  }

  invalid(name: string): boolean {
    const control = this.form.get(name);
    return !!control && control.touched && control.invalid;
  }

  trackById(_: number, api: RegistryApiAuthConfig): number | undefined {
    return api.id;
  }

  /** While any sync is running, refresh every 4 seconds; stop when none is. */
  private updatePolling(): void {
    if (!this.anyRunning) {
      this.poll?.unsubscribe();
      this.poll = undefined;
      return;
    }
    if (this.poll) {
      return;
    }
    this.poll = timer(4000, 4000).subscribe(() => {
      this.apiService.getAll().subscribe({
        next: (apis) => {
          this.apis = apis;
          this.updatePolling();
        }
      });
    });
  }

  private replaceOrAdd(saved: RegistryApiAuthConfig): void {
    const index = this.apis.findIndex((a) => a.id === saved.id);
    if (index >= 0) {
      this.apis = this.apis.map((a, i) => (i === index ? saved : a));
    } else {
      this.apis = [...this.apis, saved];
    }
  }

  private succeed(text: string): void {
    this.messageType = 'success';
    this.message = text;
  }

  private fail(error: unknown, fallback: string): void {
    const http = error as HttpErrorResponse;
    const body = http?.error;
    this.messageType = 'danger';
    this.message = (typeof body === 'string' ? body : body?.message) || fallback;
  }

  private clearMessage(): void {
    this.message = '';
    this.messageType = '';
  }
}
