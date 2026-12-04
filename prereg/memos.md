# Pre-registration memos (Solana mainnet, SPL Memo)

Wallet: `2cTh276s6om5dxaZkLaWn4DRzxNQiTLiE4Nn1d5i8oQd`

| What | Memo text | Signature | blockTime (UTC) |
|---|---|---|---|
| Self-test | `LT0|selftest|…` | `AedGGGy4MgUTR4QvhNKe4rpFXLg2LZfYSwofPT9hczZfyHtyKmjwcN1CebEdGrDYWy3xu7y2Ka7X2nuXJnbikqr` | 2026-12-04T03:36:32Z |
| `prereg/labels_v1.md` at commit `e292754ded` | `LT0|prereg|labels_v1|996b7721d1e2b713ce1afe6ede9ad4a420a8d734eec6e75a7f6cd11b1717cee6|e292754ded` | `5re8azaypQVFvvf97vxNZKaibHFuLawANiDLzEqJ1gsdWd4n2sQaKnLnfDD8bYyJBGcmVzH1f9hvE1KU7F3dZcAH` | 2026-12-04T03:42:32Z |
| `prereg/y4_v1.md` at commit `bee5b75fbf` | `LT0|prereg|y4_v1|db1d421c9ef60fe95ca531c69941a62d5c61abcd6cf4a8a7ee0571a12d3effa7|bee5b75fbf` | `4QNhkcggFYqxG4V95iopSLt7WqzUghhQTHSXGZxp1CfvigCcbF49zx3SEDcDeWWbVzCqRFmfxVB1onB3hSWpZFjz` | 2026-12-04T03:59:59Z |
| `prereg/labels_v1_1.md` at commit `0d50f3f9ab` | `LT0|prereg|labels_v1_1|a833c65698e22827a1fe11d3f9b927d763bd72b2a79fcb3aa3ce17c42e81efa4|0d50f3f9ab` | `5kNyzqeCyoNe9YJQdjsTdaPQf82deKwk42JDQv8qzh8FWQkFyrrH7bxFovvY4nCTge49AyhDCHHqmo6ZPo9TrqLn` | 2026-12-04T04:56:08Z |

Verify: `git show e292754ded:prereg/labels_v1.md | sha256sum` must print the hash in the memo text, and
`python -m lt.memo read <signature>` (or any Solana explorer) must show that memo text.
