import type { ApiResponse } from './apiResponse';
import request from '../utils/request';

export interface AppAgentDTO {
  id?: number;
  appId?: number;
  agentCode?: string;
  userId?: number;
  scopeMode?: 'ALL_IN_APP' | 'OWN_ONLY';
  enabled?: boolean;
  remark?: string;
  permissions?: string[];
  cardBalance?: number;
  targetBalance?: number;
  expectedBalance?: number;
  prices?: Record<string, number>;
  quotas?: Record<string, number>;
  quotaUsed?: Record<string, number>;
}

export interface AgentBindUserDTO {
  id: number;
  githubId: string;
  login?: string;
  name?: string;
  status?: number;
}

export const listAppAgents = (appId: number) =>
  request.get<unknown, ApiResponse<AppAgentDTO[]>>(`/applications/${appId}/agents`);

export const deleteAppAgent = (appId: number, agentId: number) =>
  request.delete<unknown, ApiResponse<void>>(`/applications/${appId}/agents/${agentId}`);

export const createAppAgent = (appId: number, data: AppAgentDTO) =>
  request.post<unknown, ApiResponse<AppAgentDTO>>(`/applications/${appId}/agents`, data);

export const updateAppAgent = (appId: number, agentId: number, data: AppAgentDTO) =>
  request.put<unknown, ApiResponse<AppAgentDTO>>(`/applications/${appId}/agents/${agentId}`, data);

export const updateAppAgentPermissions = (appId: number, agentId: number, permissions: string[]) =>
  request.put<unknown, ApiResponse<string>>(`/applications/${appId}/agents/${agentId}/permissions`, permissions);

export const updateAppAgentQuotas = (appId: number, agentId: number, quotas: Record<string, number>) =>
  request.put<unknown, ApiResponse<string>>(`/applications/${appId}/agents/${agentId}/quotas`, quotas);

export const lookupAppAgentBindUser = (appId: number, identity: string) =>
  request.get<unknown, ApiResponse<AgentBindUserDTO>>(`/applications/${appId}/agents/lookup-user`, { params: { identity } });


export interface AgentCardActivity {
  id: number;
  keyType: string;
  source: string;
  createdAt: string;
  deleted: number;
}

export const listAgentCardActivity = (appId: number, agentId: number, page: number) =>
  request.get<unknown, ApiResponse<{ records: AgentCardActivity[]; total: number }>>(
    `/applications/${appId}/agents/${agentId}/card-activity`, { params: { page } },
  );

export interface AgentLedgerEntry {
  id: number;
  action: string;
  actorId: number;
  keyType?: string;
  quantity?: number;
  unitPrice?: number;
  amount: number;
  balance: number;
  createdAt: string;
}

export const getAgentLedger = (appId: number, agentId: number, params: { page: number; action?: string; type?: string }) =>
  request.get<unknown, ApiResponse<{ records: AgentLedgerEntry[]; total: number }>>(
    `/applications/${appId}/agents/${agentId}/ledger`, { params },
  );

export interface MyAgentSummary {
  appId: number;
  appName: string;
  balance: number;
  remaining: Record<string, number>;
  prices: Record<string, number>;
  canCreate: boolean;
}

export const listMyAgents = () =>
  request.get<unknown, ApiResponse<MyAgentSummary[]>>('/dashboard/my-agents');

export const getMyAgentLedger = (appId: number, page: number) =>
  request.get<unknown, ApiResponse<{ records: AgentLedgerEntry[]; total: number }>>(
    '/dashboard/my-agents/ledger', { params: { appId, page } });
