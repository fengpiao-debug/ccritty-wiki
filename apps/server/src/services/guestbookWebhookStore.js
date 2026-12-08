import { randomUUID } from 'node:crypto'

export async function initGuestbookWebhook(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS guestbook_webhook_settings (
    id TINYINT PRIMARY KEY, enabled TINYINT NOT NULL DEFAULT 0,
    provider VARCHAR(16) NOT NULL DEFAULT 'generic', url TEXT NOT NULL, secret TEXT NOT NULL,
    version INT NOT NULL DEFAULT 0, last_status VARCHAR(16), last_attempt_at VARCHAR(30), last_error VARCHAR(200)
  ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
  await pool.query("INSERT IGNORE INTO guestbook_webhook_settings (id, url, secret) VALUES (1, '', '')")
  await pool.query(`CREATE TABLE IF NOT EXISTS guestbook_webhook_jobs (
    message_id VARCHAR(80) PRIMARY KEY, event_id CHAR(36) NOT NULL, config_version INT NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'pending', attempts INT NOT NULL DEFAULT 0,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), next_attempt_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    lease_until DATETIME(3), lease_token CHAR(36), last_error VARCHAR(200),
    INDEX webhook_ready (status, next_attempt_at), INDEX webhook_lease (lease_token)
  ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
}

export async function enqueueGuestbookWebhook(connection, messageId) {
  await connection.query(`INSERT INTO guestbook_webhook_jobs (message_id, event_id, config_version, created_at, next_attempt_at)
    SELECT ?, ?, version, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3) FROM guestbook_webhook_settings WHERE id = 1 AND enabled = 1`, [messageId, randomUUID()])
}

export function createGuestbookWebhookStore(pool) {
  return {
    async read() {
      const [rows] = await pool.query(`SELECT enabled, provider, url, secret, version,
        last_status AS lastStatus, last_attempt_at AS lastAttemptAt, last_error AS lastError FROM guestbook_webhook_settings WHERE id = 1`)
      return { ...rows[0], enabled: Boolean(rows[0].enabled) }
    },
    async save(input) {
      const connection = await pool.getConnection()
      try {
        await connection.beginTransaction()
        const [[previous]] = await connection.query('SELECT * FROM guestbook_webhook_settings WHERE id = 1 FOR UPDATE')
        const url = input.url === undefined ? previous.url : input.url.trim()
        const secret = input.secret === undefined ? previous.secret : input.secret.trim()
        if (input.enabled && !url) throw new Error('启用通知前请填写 Webhook 地址')
        const version = previous.version + 1
        await connection.query(`UPDATE guestbook_webhook_settings SET enabled = ?, provider = ?, url = ?, secret = ?, version = ?,
          last_status = NULL, last_attempt_at = NULL, last_error = NULL WHERE id = 1`, [input.enabled, input.provider, url, secret, version])
        await connection.query("UPDATE guestbook_webhook_jobs SET status = 'cancelled' WHERE status = 'pending' AND config_version <> ?", [version])
        await connection.commit()
        return { enabled: input.enabled, provider: input.provider, url, secret, version }
      } catch (error) { await connection.rollback(); throw error }
      finally { connection.release() }
    },
    async claim() {
      const token = randomUUID()
      const [result] = await pool.query(`UPDATE guestbook_webhook_jobs SET lease_token = ?, lease_until = DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 60 SECOND)
        WHERE status = 'pending' AND next_attempt_at <= UTC_TIMESTAMP(3) AND (lease_until IS NULL OR lease_until < UTC_TIMESTAMP(3))
        ORDER BY next_attempt_at LIMIT 1`, [token])
      if (!result.affectedRows) return null
      const [[job]] = await pool.query(`SELECT message_id AS messageId, event_id AS eventId, config_version AS version, attempts
        FROM guestbook_webhook_jobs WHERE lease_token = ?`, [token])
      const [[message]] = await pool.query(`SELECT id, display_nickname AS nickname, markdown, created_at AS createdAt,
        (SELECT COUNT(*) FROM guestbook_assets WHERE message_id = guestbook_messages.id) AS attachmentCount
        FROM guestbook_messages WHERE id = ?`, [job.messageId])
      return { ...job, token, message }
    },
    async cancel(job) {
      await pool.query("UPDATE guestbook_webhook_jobs SET status = 'cancelled', lease_until = NULL, lease_token = NULL WHERE message_id = ? AND lease_token = ?", [job.messageId, job.token])
    },
    async finish(job, error) {
      const attempts = job.attempts + 1
      const status = !error ? 'sent' : attempts >= 3 ? 'failed' : 'pending'
      const delaySeconds = attempts === 1 ? 60 : 300
      const [result] = await pool.query(`UPDATE guestbook_webhook_jobs SET status = ?, attempts = ?, last_error = ?, lease_token = NULL, lease_until = NULL,
        next_attempt_at = DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? SECOND) WHERE message_id = ? AND lease_token = ? AND status = 'pending'`,
      [status, attempts, error.slice(0, 200), delaySeconds, job.messageId, job.token])
      if (result.affectedRows) await pool.query(`UPDATE guestbook_webhook_settings SET last_status = ?, last_attempt_at = ?, last_error = ?
        WHERE id = 1 AND version = ?`, [status === 'pending' ? 'retrying' : status, new Date().toISOString(), error.slice(0, 200), job.version])
    },
    async recordTest(settings, error) {
      await pool.query(`UPDATE guestbook_webhook_settings SET last_status = ?, last_attempt_at = ?, last_error = ? WHERE id = 1 AND version = ?`,
        [error ? 'test_failed' : 'test_sent', new Date().toISOString(), error.slice(0, 200), settings.version])
    },
    async cleanup() {
      await pool.query("DELETE FROM guestbook_webhook_jobs WHERE status <> 'pending' AND created_at < DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 30 DAY)")
    },
  }
}
