/**
 * Read-only order lookup repository using parameterized prepared statements.
 */

export function getOrderById(db, rawOrderId) {
  let orderId = NaN;
  if (typeof rawOrderId === 'number') {
    orderId = rawOrderId;
  } else if (typeof rawOrderId === 'string' && /^\d+$/.test(rawOrderId.trim())) {
    orderId = Number(rawOrderId.trim());
  }
  if (!Number.isSafeInteger(orderId) || orderId <= 0) {
    throw new RangeError('orderId must be a positive safe integer');
  }

  const stmt = db.prepare(
    'SELECT id, customer_id, status, total_cents, created_at FROM orders WHERE id = ?'
  );
  return stmt.get(orderId) || null;
}
