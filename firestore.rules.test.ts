/**
 * Waymark Firestore Rules Adversarial Spec Matrix ("Dirty Dozen")
 * Documents expected PERMISSION_DENIED outcomes for every attack vector
 * verified against DRAFT_firestore.rules -> firestore.rules.
 */

export interface SecurityTestCase {
  id: string;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  payloadSummary: string;
  ruleGate: string;
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 'DD-01',
    name: 'Shadow Field Injection on Report Create',
    collection: '/reports/{reportId}',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payloadSummary: '{ ...validReport, isOfficial: true }',
    ruleGate: 'isValidReport().keys().hasOnly([...])',
  },
  {
    id: 'DD-02',
    name: 'Identity Spoofing on Report Create',
    collection: '/reports/{reportId}',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payloadSummary: '{ ...validReport, createdBy: "victim_uid" }',
    ruleGate: 'incoming().createdBy == request.auth.uid',
  },
  {
    id: 'DD-03',
    name: 'Self-Assigned Admin Role on User Create',
    collection: '/users/{userId}',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payloadSummary: '{ ...validUser, role: "admin" }',
    ruleGate: 'data.role == "member"',
  },
  {
    id: 'DD-04',
    name: 'Cross-User PII Profile Read',
    collection: '/users/{userA}/private/profile',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    payloadSummary: 'User B requests GET /users/userA/private/profile',
    ruleGate: 'isOwner(userId) || isAdmin()',
  },
  {
    id: 'DD-05',
    name: 'Unverified Email Admin Spoof',
    collection: '/reports/{reportId}',
    operation: 'delete',
    expected: 'PERMISSION_DENIED',
    payloadSummary: 'email matches admin with email_verified: false',
    ruleGate: 'isVerifiedUser() -> request.auth.token.email_verified == true',
  },
  {
    id: 'DD-06',
    name: 'Oversized Report Description (>300 chars)',
    collection: '/reports/{reportId}',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payloadSummary: '{ ...validReport, description: "a".repeat(1500) }',
    ruleGate: 'data.description.size() <= 300',
  },
  {
    id: 'DD-07',
    name: 'Affected Vehicles Array Poisoning',
    collection: '/reports/{reportId}',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payloadSummary: '{ ...validReport, affectedVehicles: ["Motorcycle", "Car", "Truck"] }',
    ruleGate: 'list.size() <= 2 && list.hasOnly(["Motorcycle", "Car"])',
  },
  {
    id: 'DD-08',
    name: 'ID Poisoning with Special Characters / Excess Length',
    collection: '/reports/{badId}',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payloadSummary: 'reportId = "bad/id$%" or 200-char string',
    ruleGate: 'isValidId(reportId)',
  },
  {
    id: 'DD-09',
    name: 'Client Timestamp Forgery',
    collection: '/reports/{reportId}',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payloadSummary: '{ ...validReport, createdAt: Timestamp(yesterday) }',
    ruleGate: 'isValidTimestamp(incoming().createdAt) -> val == request.time',
  },
  {
    id: 'DD-10',
    name: 'Confirm Count Jump Manipulation',
    collection: '/reports/{reportId}',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payloadSummary: '{ confirmCount: existing.confirmCount + 50 }',
    ruleGate: 'incoming().confirmCount == existing().confirmCount + 1',
  },
  {
    id: 'DD-11',
    name: 'Mutation After Resolved Terminal State',
    collection: '/reports/{resolvedId}',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payloadSummary: 'Non-admin edits report where roadStatus == "Resolved"',
    ruleGate: 'existing().roadStatus != "Resolved"',
  },
  {
    id: 'DD-12',
    name: 'Cross-User Saved Trips List Query',
    collection: '/users/{userA}/trips',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    payloadSummary: 'User B executes list on /users/userA/trips',
    ruleGate: 'resource.data.ownerId == request.auth.uid && userId == request.auth.uid',
  },
];
