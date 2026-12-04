# Pre-registration memos (Solana mainnet, SPL Memo)

Wallet: `2cTh276s6om5dxaZkLaWn4DRzxNQiTLiE4Nn1d5i8oQd`

| What | Memo text | Signature | blockTime (UTC) |
|---|---|---|---|
| Self-test | `LT0|selftest|…` | `AedGGGy4MgUTR4QvhNKe4rpFXLg2LZfYSwofPT9hczZfyHtyKmjwcN1CebEdGrDYWy3xu7y2Ka7X2nuXJnbikqr` | 2026-12-04T03:36:32Z |
| `prereg/labels_v1.md` at commit `e292754ded` | `LT0|prereg|labels_v1|996b7721d1e2b713ce1afe6ede9ad4a420a8d734eec6e75a7f6cd11b1717cee6|e292754ded` | `5re8azaypQVFvvf97vxNZKaibHFuLawANiDLzEqJ1gsdWd4n2sQaKnLnfDD8bYyJBGcmVzH1f9hvE1KU7F3dZcAH` | 2026-12-04T03:42:32Z |

Verify: `git show e292754ded:prereg/labels_v1.md | sha256sum` must print the hash in the memo text, and
`python -m lt.memo read <signature>` (or any Solana explorer) must show that memo text.
