import request from '../utils/request';
import type { ApiResponse } from './apiResponse';
import type { Challenge } from '../components/usePublicChallenge';

export interface DeveloperAuthOptions { mailReady: boolean; registrationReady: boolean; allowedEmailDomains: string[] }
export const developerAuthApi = {
  options: () => request.get<unknown, ApiResponse<DeveloperAuthOptions>>('/auth/email/options'),
  sendCode: (email: string, action: 'register' | 'recover', challenge: Challenge) =>
    request.post<unknown, ApiResponse<null>>('/auth/email/send-code', { email, action, challenge }),
  register: (data: { email: string; code: string; password: string }) => request.post('/auth/email/register', data),
  recover: (data: { email: string; code: string; password: string }) => request.post('/auth/email/recover', data),
  passwordCode: () => request.post('/auth/password-code'),
  bindGithub: (currentPassword: string) => request.post<unknown, ApiResponse<{ authorizationUrl: string }>>('/user/github-binding/start', { currentPassword }),
  getRegistrationPolicy: () => request.get<unknown, ApiResponse<{ allowedEmailDomains: string }>>('/config/developer-registration'),
  setRegistrationPolicy: (allowedEmailDomains: string) => request.put('/config/developer-registration', { allowedEmailDomains }),
};
