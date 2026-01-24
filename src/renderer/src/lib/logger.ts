/**
 * Frontend logger that sends logs to main process via IPC.
 * Logs are written to file by the main process winston logger.
 */

type LogLevel = 'debug' | 'info' | 'warn' | 'error'

class FrontendLogger {
  private async sendLog(
    level: LogLevel,
    message: string,
    meta?: Record<string, unknown>
  ): Promise<void> {
    try {
      await window.api.log(level, message, meta)
    } catch (error) {
      // Fallback to console if IPC fails
      console.error('[Logger] Failed to send log via IPC:', error)
      console[level === 'debug' ? 'log' : level](message, meta)
    }
  }

  debug(message: string, meta?: Record<string, unknown>): void {
    void this.sendLog('debug', message, meta)
  }

  info(message: string, meta?: Record<string, unknown>): void {
    void this.sendLog('info', message, meta)
  }

  warn(message: string, meta?: Record<string, unknown>): void {
    void this.sendLog('warn', message, meta)
  }

  error(message: string, meta?: Record<string, unknown>): void {
    void this.sendLog('error', message, meta)
  }
}

export const logger = new FrontendLogger()
