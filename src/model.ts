export const labels: Record<string, string> = {
  needs_you: '需我决定', in_progress: '进行中', waiting: '等待中', planned: '已计划',
  done: '已完成', canceled: '已取消'
}
export function statusText(status: string) {
  return Object.hasOwn(labels, status) ? labels[status] : status
}
// Restrict writes to two specific transitions. Never resolve asks, cancel or force-close.
export function moves(status: string): string[] {
  if (status === 'planned') return ['in_progress']
  if (status === 'in_progress') return ['done']
  return []
}
