# Registry Tag verification

## Automated

Latest full suite before browser QC:1078tests107filesPASS, TypeScriptPASS, production buildPASS. Full lint0errors80warnings; new registry files lint clean. Regression tests verify admin mutation gate, authenticated read, stable rename/color ID, archived retain/reject new, unknown IDs, fresh legacy JSON preservation, ordered dedupe/rollback, Content PATCH tagIds assignment/omission/clear and client-server-only boundary.

## Browser local 2026-10-14

User started dev via Corepack; port3000 PID68137. GET /api/tags200 initially empty confirms startup schema works. Affiliate-QC reused; no production/real publication/media upload.

- /content header Tag button opens shadcn Sheet registry; dev admin controls Register/Edit/Archive present.
- Created local synthetic QC Tag Registry color info through form; readback ID6ObaQnuRv-EHzZ3a4sHOR revision1.
- Renamed same ID to QC Tag Hijau; changed color success via real pointer interaction and readback revision3.
- Archive AlertDialog confirms historical retention; API archivedAt populated.
- Archived Tag absent from New Content picker; no free-create row. Input placeholder Pilih atau cari Tag, empty instructions ask admin.
- Reactivated via UI, closed Sheet then opened New Content without page reload; active option immediately available. Selecting it shows green Badge chip. Did not submit/upload Content.
- Re-archived synthetic Tag at end, revision6; left history instead of deleting it. No Content assigned test Tag.
- All Affiliate-QC tabs closed after checks, completion receipts done:true.

Screenshot capture timed out. Functional DOM/readback evidence passed; visual screenshot QC remains incomplete. Viewer/editor real-session browser checks and saved edit-Content UI roundtrip were not run; server permissions and assignment roundtrip covered by automated tests. Do not claim those browser cases verified.

## Scope

Migration0045 additive, no dummy Tag import or physical deletion. Legacy JSON untouched, registered readbacks derive stable relations. No subagent/worktree, commit/push/deploy, production access, env/credential change.
