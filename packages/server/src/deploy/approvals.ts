type PendingApproval = {
  sessionId: string;
  settle: (approved: boolean) => void;
};

const pendingApprovals = new Map<string, PendingApproval>();

// Registers a question for the user. An interrupted reply counts as a "no".
export function openApproval(sessionId: string, signal?: AbortSignal) {
  const approvalId = crypto.randomUUID();
  const { promise: answer, resolve } = Promise.withResolvers<boolean>();

  const settle = (approved: boolean) => {
    pendingApprovals.delete(approvalId);
    signal?.removeEventListener("abort", refuse);
    resolve(approved);
  };
  const refuse = () => settle(false);

  pendingApprovals.set(approvalId, { sessionId, settle });
  if (signal?.aborted) refuse();
  else signal?.addEventListener("abort", refuse);

  return { approvalId, answer };
};

// Returns false when nothing is waiting under that id in that session
export function answerApproval(sessionId: string, approvalId: string, approved: boolean): boolean {
  const pending = pendingApprovals.get(approvalId);
  if (!pending || pending.sessionId !== sessionId) return false;

  pending.settle(approved);
  return true;
};
