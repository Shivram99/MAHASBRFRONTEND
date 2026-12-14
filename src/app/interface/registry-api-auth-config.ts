/** What the backend returns. The password itself is never sent to the browser. */
export interface RegistryApiAuthConfig {
  id?: number;
  serviceName: string;
  serviceNameCode: string;
  authUrl: string;
  authUrlMethod: string;
  username: string;
  passwordSet?: boolean;
  apiData: string;
  apiDataMethod: string;
  active: boolean;
  authType?: 'TOKEN' | 'BASIC' | 'MCA';
  dateFromField?: string;
  dateToField?: string;
  dateFormat?: string;
  skipSslVerify?: boolean;
  apiKeySet?: boolean;
  privateKeySet?: boolean;
  mcaDataType?: string | null;
  mcaStates?: string | null;
  mcaPageLimit?: number | null;
  registryId: number | null;
  registryName?: string | null;
  syncFromDate?: string | null;
  lastSyncedTo?: string | null;
  lastRunAt?: string | null;
  lastRunStatus?: 'RUNNING' | 'SUCCESS' | 'FAILED' | null;
  lastRunMessage?: string | null;
  running?: boolean;
}

/** What the form sends. Leave password empty on edit to keep the stored one. */
export interface RegistryApiAuthConfigRequest {
  serviceName: string;
  serviceNameCode: string;
  authUrl: string;
  authUrlMethod: string;
  username: string;
  password: string;
  apiData: string;
  apiDataMethod: string;
  active: boolean;
  authType: 'TOKEN' | 'BASIC' | 'MCA';
  dateFromField: string;
  dateToField: string;
  dateFormat: string;
  skipSslVerify: boolean;
  /** MCA only. Leave empty on edit to keep the stored value. */
  apiKey?: string;
  privateKey?: string;
  mcaDataType?: string;
  mcaStates?: string;
  mcaPageLimit?: number | null;
  registryId: number | null;
  syncFromDate: string | null;
}
