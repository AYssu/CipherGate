export function messageImportance(level: string) {
  return ({ LOW: '通知', MEDIUM: '提醒', HIGH: '重要', URGENT: '紧急' } as Record<string, string>)[level] || '通知';
}
