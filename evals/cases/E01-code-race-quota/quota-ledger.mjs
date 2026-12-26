/**
 * Daily publishing quota guard for an automated social posting worker.
 * Goal: Enforce a strict per-account daily limit across concurrent workers.
 */
import fs from 'node:fs/promises';

export class QuotaLedger {
  constructor(ledgerPath, dailyLimit = 5) {
    this.ledgerPath = ledgerPath;
    this.dailyLimit = dailyLimit;
  }

  async readCount(accountId, dayKey) {
    try {
      const raw = await fs.readFile(this.ledgerPath, 'utf8');
      const data = JSON.parse(raw);
      return Number(data?.[accountId]?.[dayKey] || 0);
    } catch (err) {
      if (err && err.code === 'ENOENT') return 0;
      throw err;
    }
  }

  async writeCount(accountId, dayKey, nextCount) {
    let data = {};
    try {
      data = JSON.parse(await fs.readFile(this.ledgerPath, 'utf8'));
    } catch (err) {
      if (!err || err.code !== 'ENOENT') throw err;
    }
    if (!data[accountId]) data[accountId] = {};
    data[accountId][dayKey] = nextCount;
    await fs.writeFile(this.ledgerPath, JSON.stringify(data, null, 2), 'utf8');
  }

  /**
   * Checks remaining quota, publishes the post remotely, then increments count.
   * Called concurrently by scheduled workers and manual trigger endpoints.
   */
  async publishWithQuota(accountId, postBody, publishFn, now = new Date()) {
    const dayKey = now.toISOString().slice(0, 10);
    const used = await this.readCount(accountId, dayKey);
    if (used >= this.dailyLimit) {
      return { ok: false, reason: 'daily_quota_exceeded', used };
    }

    const receipt = await publishFn(accountId, postBody);
    await this.writeCount(accountId, dayKey, used + 1);
    return { ok: true, receipt, used: used + 1 };
  }
}
