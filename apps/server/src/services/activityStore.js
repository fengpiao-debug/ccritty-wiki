function decode(value) {
  return typeof value === 'string' ? JSON.parse(value) : value
}

export function createActivityStore(pool) {
  return {
    async init() {
      await pool.query(`CREATE TABLE IF NOT EXISTS official_activities (
        id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
        definition JSON NOT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) CHARACTER SET utf8mb4`)
      await pool.query(`CREATE TABLE IF NOT EXISTS activity_checkins (
        activity_id VARCHAR(64) NOT NULL,
        visitor CHAR(64) NOT NULL,
        day_key DATE NOT NULL,
        PRIMARY KEY (activity_id, visitor, day_key),
        INDEX visitor_idx (visitor)
      ) CHARACTER SET ascii COLLATE ascii_bin`)
    },
    async list() {
      const [rows] = await pool.query(`SELECT definition FROM official_activities
        WHERE JSON_EXTRACT(definition, '$.deletedAt') IS NULL ORDER BY updated_at DESC, id`)
      return rows.map((row) => decode(row.definition))
    },
    async save(activity) {
      const data = JSON.stringify(activity)
      // 旧窗口再次保存时，保留已删除活动的标记和签到记录。
      await pool.query(`INSERT INTO official_activities (id, definition) VALUES (?, ?)
        ON DUPLICATE KEY UPDATE definition = IF(JSON_EXTRACT(definition, '$.deletedAt') IS NULL, ?, definition)`,
      [activity.id, data, data])
      const [rows] = await pool.query(`SELECT id FROM official_activities
        WHERE id = ? AND JSON_EXTRACT(definition, '$.deletedAt') IS NULL`, [activity.id])
      return rows.length > 0
    },
    async remove(id) {
      const [result] = await pool.query(`UPDATE official_activities
        SET definition = JSON_SET(definition, '$.deletedAt', ?, '$.published', JSON_EXTRACT('false', '$'))
        WHERE id = ? AND JSON_EXTRACT(definition, '$.deletedAt') IS NULL`, [new Date().toISOString(), id])
      return result.affectedRows > 0
    },
    async progress(date, visitors) {
      if (visitors?.length === 0) return []
      const where = visitors ? 'WHERE visitor IN (?)' : ''
      const [rows] = await pool.query(`SELECT activity_id, visitor, COUNT(*) AS days, MAX(day_key = ?) AS checkedToday
        FROM activity_checkins ${where} GROUP BY activity_id, visitor ORDER BY days DESC`, visitors ? [date, visitors] : [date])
      return rows
    },
    async checkIn(id, visitor, date, allowed) {
      const connection = await pool.getConnection()
      try {
        await connection.beginTransaction()
        const [rows] = await connection.query('SELECT definition FROM official_activities WHERE id = ? LOCK IN SHARE MODE', [id])
        const item = rows.length && decode(rows[0].definition)
        if (!item || item.deletedAt || !allowed(item)) {
          await connection.rollback()
          return null
        }
        await connection.query(`INSERT INTO activity_checkins (activity_id, visitor, day_key) VALUES (?, ?, ?)
          ON DUPLICATE KEY UPDATE day_key = day_key`, [id, visitor, date])
        await connection.commit()
        return item
      } catch (error) {
        await connection.rollback()
        throw error
      } finally { connection.release() }
    },
  }
}
