import type { ApiResponse } from './apiResponse';
export type UserInfo = User;
import request from '../utils/request';

export interface User {
  id: number;
  githubId?: string | null;
  login: string;
  name: string;
  email: string;
  emailBindingRequired?: boolean;
  emailBoundAt?: string;
  avatarUrl: string;
  status: number;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string;
  roles?: Role[];
  menus?: Menu[];
}

export interface Role {
  id: number;
  roleName: string;
  roleCode: string;
  description: string;
}

export interface Menu {
  id: number;
  menuName: string;
  menuCode: string;
  parentId: number;
  menuType: number;
  path: string;
  component: string;
  icon: string;
  sortOrder: number;
  visible: number;
  status: number;
  children?: Menu[];
}

// 用户管理 API
export const userApi = {
  // 获取用户列表
  getUsers: () => request.get<unknown, ApiResponse<User[]>>('/users'),

  // 获取用户详情
  getUserById: (id: number) => request.get<unknown, ApiResponse<User>>(`/users/${id}`),

  // 更新用户
  updateUser: (id: number, userData: Partial<User> & { roleIds?: number[] }) =>
    request.put<unknown, ApiResponse<string>>(`/users/${id}`, userData),

  // 删除用户
  deleteUser: (id: number) => request.delete<unknown, ApiResponse<string>>(`/users/${id}`),

  // 更新用户状态
  updateUserStatus: (id: number, status: number) => 
    request.put<unknown, ApiResponse<string>>(`/users/${id}/status`, null, { params: { status } }),

  // 重置用户密码
  resetPassword: (id: number, password: string) => 
    request.put<unknown, ApiResponse<string>>(`/users/${id}/password`, { password }),

  // 获取当前用户信息
  getCurrentUserInfo: () => request.get<unknown, ApiResponse<User>>('/user/info'),

  // 获取当前用户基本信息
  getCurrentUserProfile: () => request.get<unknown, ApiResponse<User>>('/user/profile'),

  // 更新当前用户信息
  updateCurrentUserProfile: (userData: Partial<User> & { roleIds?: number[] }) =>
    request.put<unknown, ApiResponse<string>>('/user/profile', userData),

  // 退出登录
  logout: () => request.post<unknown, ApiResponse<string>>('/logout'),
};
