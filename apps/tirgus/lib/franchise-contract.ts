export const FRANCHISE_HOME = "/fransize";
export const FRANCHISE_CABINET = "/fransize/kabinets";
export const FRANCHISE_LOGIN = "/fransize/login";
export const FRANCHISE_REGISTER = "/fransize/registreties";
export const FRANCHISE_CONSENT_VERSION = "franchise-contact-v1";
export const FRANCHISE_SCHEMA_VERSION = "franchise-entry-v2";

export const FRANCHISE_INTERESTS = [
  { value: "new-point", label: "Izveidot jaunu IziPizi punktu" },
  { value: "existing-point", label: "Sadarbība esošā pakomātā" },
  { value: "community", label: "Attīstīt sadarbību savā apkārtnē" },
] as const;
export type FranchiseInterest = typeof FRANCHISE_INTERESTS[number]["value"];
export type FranchiseApplicationStatus = "pending" | "approved" | "rejected";
export type FranchiseMembershipStatus = "active" | "suspended";
export type FranchiseReviewAction = "approve" | "reject" | "suspend" | "resume";

export type FranchiseApplication = {
  id: string;
  contactName: string;
  phone: string;
  city: string;
  interest: FranchiseInterest;
  company: string;
  message: string;
  consentVersion: string;
  status: FranchiseApplicationStatus;
  revision: number;
  submittedAt: string;
  updatedAt: string;
  decisionReason: string | null;
  source?: "tirgus" | null;
};
export type FranchiseState = {
  application: FranchiseApplication | null;
  membership: { status: FranchiseMembershipStatus; updatedAt: string } | null;
};
export type FranchiseAdminApplication = FranchiseApplication & {
  email: string;
  membershipStatus: FranchiseMembershipStatus | null;
};
export type FranchiseApplicationInput = {
  contactName: string;
  phone: string;
  city: string;
  interest: FranchiseInterest;
  company: string;
  message: string;
  consent: boolean;
  requestId: string;
  expectedRevision: number;
  source?: "tirgus" | null;
  website?: string;
};
export type FranchiseReviewInput = {
  applicationId: string;
  action: FranchiseReviewAction;
  reason: string;
  requestId: string;
  expectedRevision: number;
};
export type FranchiseFailure = { ok: false; code: string; error: string };
export type FranchiseStateResponse = { ok: true; state: FranchiseState; submissionCreated?: boolean } | FranchiseFailure;
export type FranchiseReadinessResponse = {
  ready: boolean;
  version: typeof FRANCHISE_SCHEMA_VERSION;
};
export type FranchiseListResponse = {
  ok: true;
  items: FranchiseAdminApplication[];
  nextCursor: string | null;
} | FranchiseFailure;
