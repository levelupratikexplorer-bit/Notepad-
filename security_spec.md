# Security Specification — PRATIK'S PEN Firestore Rules

## 1. Data Invariants
1. **Strict Owner Isolation**: Every user collection (`/users/{userId}/private/{profileDocId}`, `/users/{userId}/folders/{folderId}`, `/users/{userId}/stories/{storyId}`, `/users/{userId}/documents/{docId}`, `/users/{userId}/sessions/{sessionId}`) is readable and writable **only** by the verified authenticated user whose `request.auth.uid == userId` and `request.auth.token.email_verified == true`.
2. **PII Isolation**: User email, display name, and avatar live exclusively in `/users/{userId}/private/profile` and are never readable by other users.
3. **Immutable Ownership & Creation Timestamps**: `userUid` (or `uid`), document ID mirrors (`clientId` / `sessionId`), and `createdAt` cannot be modified after creation. All server timestamps (`createdAt`, `updatedAt`, `lastSyncAt`, `lastActiveAt`) must equal `request.time`.
4. **Strict Field Allowlisting & Size Bounds**: Every write enforces `keys().hasAll(...) && keys().hasOnly(...)` on create and `diff(existing()).affectedKeys().hasOnly(...)` on update, plus explicit string/array size limits to block ghost fields and resource exhaustion.
5. **Path ID Validation**: All single-document operations validate ID path segments against `^[a-zA-Z0-9_\-]+$` (1–128 chars).

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read/write**: Any read/write on `/users/uid1/documents/doc1` with `request.auth == null`.
2. **Unverified email write**: Creating a document with `request.auth.token.email_verified == false`.
3. **Cross-user read (IDOR)**: `uid2` attempting `get` or `list` on `/users/uid1/documents` or `/users/uid1/private/profile`.
4. **Cross-user write spoofing**: `uid2` attempting to create `/users/uid1/documents/doc1` or setting `userUid: "uid1"` inside `/users/uid2/documents/doc1`.
5. **Ghost field injection**: Creating a document with an extra unexpected key `{ ..., isAdmin: true }`.
6. **Update-gap ownership hijack**: Updating `/users/uid1/documents/doc1` while changing `userUid` or `clientId` or `createdAt`.
7. **Forged timestamp**: Creating or updating a document with a backdated `updatedAt` instead of `request.time`.
8. **Oversized document ID poisoning**: Writing to `/users/uid1/documents/` with a 200-char ID or invalid characters (`../evil`).
9. **Oversized string / Denial of Wallet**: Writing a document with `title` > 500 chars or `content` > 850,000 chars.
10. **Unbounded array injection**: Writing a document with 100 tags (`tags.size() > 50`) or non-string first tag (`tags: [123]`).
11. **Invalid enum / collection**: Creating a folder or document with `collection: "admin"` or `theme: "rainbow"`.
12. **Root/unknown path access**: Attempting to read/write `/admins/uid1` or `/users/uid1` directly outside allowed subcollections.
