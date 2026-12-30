type Flush = () => Promise<boolean | void>;
const pending = new Set<Flush>();
export function registerPendingSave(flush: Flush) {
  pending.add(flush);
  return () => {
    pending.delete(flush);
  };
}
export async function flushAllPendingSaves() {
  const results = await Promise.allSettled([...pending].map(async (fn) => fn()));
  if (results.some((r) => r.status === 'rejected' || r.value === false))
    throw new Error('还有内容未保存，请重试后再继续。');
}
