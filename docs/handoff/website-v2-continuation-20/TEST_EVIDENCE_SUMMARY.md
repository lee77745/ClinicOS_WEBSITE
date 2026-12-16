# Test Evidence Summary — Website V2

Results by the round in which each test **actually ran**. Earlier results are not relabeled as Continuation 20 results.

**Status values:** PASS · FAIL · NOT_RUN · EVIDENCE_PENDING

## C18 (earlier round)

| Test | Result |
|---|---|
| Game unit tests | 545/545 PASS |
| 3D version check | 9/9 PASS |
| 3D TypeScript type check | PASS |
| Browser verification | 50/50 PASS |

## C19 (earlier round)

| Test | Result |
|---|---|
| Website unit tests (npm test) | 204/204 PASS |
| Privacy notice browser verification | 24/24 PASS, run twice (before and after the link-styling change) |
| Preview gate G1–G9 | PASS |
| Proxy logic, local | 7/7 PASS |
| Diagnostic access control, local | 5/5 PASS |
| Delivery-test safety refusals | 2/2 PASS (nothing was sent) |

## C20 (this round)

| Test | Result |
|---|---|
| Game favicon isolated build | PASS: links kept, no extra files, bundle names unchanged |
| Withdrawn asset ignore check | 2/2 PASS |
| Retention register template structure | 8/8 PASS (package parts parse; not opened in a spreadsheet application) |

## Not run in C20 (not marked PASS)

| Test | Status |
|---|---|
| Website unit tests (full) | NOT_RUN in C20; no website page or code changed |
| Game full regression | NOT_RUN; scheduled after the release candidate is final |
| Browser verification | NOT_RUN in C20 |
| Real email and instant-message delivery test | NOT_RUN |
| Isolated proxy verification | NOT_RUN; external authorization pending |
| Production environment verification | EVIDENCE_PENDING |
| Owner visual acceptance | EVIDENCE_PENDING |
