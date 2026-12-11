const { pool } = require('../config/database');
const AppError = require('../utils/AppError');
const GROUP = 'pricing';
const KEY = 'special_period_surcharges';
function decode(row) {
  if (!row || row.deleted_at) return { revision: 0, periods: [] };
  const config = JSON.parse(row.value);
  if (!Number.isSafeInteger(config.revision) || !Array.isArray(config.periods)) throw new Error('Invalid special-period configuration');
  return config;
}
class SpecialPeriodSurchargeRepository {
  constructor(db = pool) { this.pool = db; }
  async read() {
    const [rows] = await this.pool.query('SELECT value, deleted_at FROM settings WHERE group_name=? AND key_name=?', [GROUP, KEY]);
    return decode(rows[0]);
  }
  async save(expectedRevision, periods, userId) {
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      // The unique settings key serializes even the first two concurrent saves.
      await conn.query(`INSERT INTO settings (group_name,key_name,value,data_type,created_by,updated_by)
        VALUES (?,?,'{"revision":0,"periods":[]}','JSON',?,?) ON DUPLICATE KEY UPDATE id=id`, [GROUP,KEY,userId,userId]);
      const [rows] = await conn.query('SELECT value, deleted_at FROM settings WHERE group_name=? AND key_name=? FOR UPDATE', [GROUP,KEY]);
      const current = decode(rows[0]);
      if (current.revision !== expectedRevision) throw new AppError('Settings changed. Reload before saving.', {statusCode:409,errorCode:'SPECIAL_PERIOD_STALE'});
      const config = { revision: current.revision + 1, periods };
      await conn.query(`UPDATE settings SET value=?, data_type='JSON', deleted_at=NULL, updated_by=?, updated_by_user_id=?
        WHERE group_name=? AND key_name=?`, [JSON.stringify(config),userId,userId,GROUP,KEY]);
      await conn.commit(); return config;
    } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
  }
}
module.exports = SpecialPeriodSurchargeRepository;
