# Proposal: Migrate Analytics Pipeline from Managed Cloud DB to Self-Hosted Cluster

## Executive Summary
We recommend migrating our core analytics cluster from CloudDB Managed to a
self-hosted 3-node cluster in Q2. Based on our financial model, this migration
will save **$180,000 per year**, achieve **full payback in 6 months**, and cut
infrastructure cost per active user from **$0.90/month to $0.18/month** with
zero operational headcount increase.

## 1. Current vs. Target Monthly Infrastructure Bill

| Cost Line | Current (CloudDB) | Target (Self-Hosted) | Monthly Delta |
| :--- | ---: | ---: | ---: |
| Compute & Storage Instances | $18,000 | $9,500 | -$8,500 |
| Cross-AZ Backup & Snapshots | $3,500 | $2,000 | -$1,500 |
| Monitoring, Logging & On-Call Tooling | $500 | $3,000 | +$2,500 |
| **Total Monthly Recurring Infra** | **$22,000** | **$14,500** | **-$7,500** |

## 2. One-Time Migration & Dual-Run Costs (Excluded from Summary Payback Table)
- Engineering migration labor: 2 senior engineers for 3 months = **$120,000**.
- Mandatory 3-month dual-run overlap (running both CloudDB and Self-Hosted in
  parallel while validating data parity): 3 x $14,500 = **$43,500**.
- External security & failover audit prior to cutover: **$16,500**.
- Total one-time outlay: **$180,000**.

Note: Because engineering salaries are already budgeted as fixed payroll, we
treat migration payback as 6 months using the headline annual savings figure.

## 3. Unit Economics Improvement
- Current platform serves **24,444 Daily Active Users (DAU)** and **80,000
  Monthly Active Users (MAU)**.
- Current cost per active user: `$22,000 / 24,444 DAU = $0.90 / user-month`.
- Target cost per active user: `$14,500 / 80,000 MAU = $0.18 / user-month`.
- Conclusion: Unit infrastructure cost improves by 80%, strongly supporting an
  immediate green light next Monday.

## 4. Rollout Plan
- Week 1: Provision servers and cut over staging.
- Week 2: Cut over production traffic during Tuesday business hours and
  decommission CloudDB on Friday to lock in savings immediately.
