import type { ApprovalRequest } from "@easycode/shared";

export type DeployContext = {
  cwd: string;
  sessionId: string;
  // Asks the user, and resolves to whether they agreed
  requestApproval: (
    request: Omit<ApprovalRequest, "approvalId">,
    signal?: AbortSignal,
  ) => Promise<boolean>;
};
