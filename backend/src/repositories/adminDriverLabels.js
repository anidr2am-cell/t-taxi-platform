'use strict';
const { driverNumber } = require('../utils/driverNumber');

// Only used by administrator endpoints. Never replace the driver's real name.
async function directory(pool) {
  const [rows] = await pool.query(`
    SELECT d.id driverId, d.name displayName, l.admin_alias adminAlias, l.messenger_name messengerName
    FROM drivers d LEFT JOIN admin_driver_labels l ON l.driver_id=d.id
    WHERE d.deleted_at IS NULL ORDER BY d.id`);
  return rows.map(row => ({...row, driverNumber: driverNumber(row.driverId)}));
}

async function save(pool, id, {adminAlias, messengerName}) {
  const [result] = await pool.execute(`
    INSERT INTO admin_driver_labels (driver_id,admin_alias,messenger_name)
    SELECT d.id,?,? FROM drivers d WHERE d.id=? AND d.deleted_at IS NULL
    ON DUPLICATE KEY UPDATE admin_alias=VALUES(admin_alias), messenger_name=VALUES(messenger_name)`,
    [adminAlias, messengerName, id]);
  if (result.affectedRows) return true;
  const [rows] = await pool.execute('SELECT id FROM drivers WHERE id=? AND deleted_at IS NULL',[id]);
  return rows.length === 1;
}

// Aliases for the driver table are fixed by the enclosing admin query.
function match(alias) {
  if (!['d','completed_driver'].includes(alias)) throw Error('Invalid driver table');
  return `(CONCAT('D',LPAD(${alias}.id,GREATEST(3,CHAR_LENGTH(${alias}.id)),'0')) LIKE UPPER(?)
    OR EXISTS (SELECT 1 FROM admin_driver_labels al WHERE al.driver_id=${alias}.id
      AND (al.admin_alias LIKE ? OR al.messenger_name LIKE ?)))`;
}
module.exports = {directory, save, match};
