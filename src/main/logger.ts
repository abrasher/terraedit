/**
 * Structured logging utility using winston.
 * Logs to file in production, console in development.
 */

import winston from 'winston'
import path from 'path'
import { app } from 'electron'

const isDevelopment =
  process.env.NODE_ENV === 'development' || process.env.NODE_ENV !== 'production'
const logLevel = isDevelopment ? 'debug' : 'info'

// Custom format for console output in development
const consoleFormat = winston.format.combine(
  winston.format.colorize(),
  winston.format.timestamp({ format: 'HH:mm:ss' }),
  winston.format.printf((info: winston.Logform.TransformableInfo) => {
    const { timestamp, level, message, ...meta } = info
    const metaStr = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : ''
    return `${String(timestamp)} [${String(level)}] ${String(message)}${metaStr}`
  })
)

// JSON format for file output in production
const fileFormat = winston.format.combine(
  winston.format.timestamp(),
  winston.format.errors({ stack: true }),
  winston.format.json()
)

// Create transports array
const transports: winston.transport[] = []

// Always add console transport in development
if (isDevelopment) {
  transports.push(
    new winston.transports.Console({
      format: consoleFormat,
    })
  )
}

// Add file transport if app is ready (has access to paths)
if (app.isReady()) {
  const logDir = app.getPath('logs')
  transports.push(
    new winston.transports.File({
      filename: path.join(logDir, 'terrain-editor.log'),
      format: fileFormat,
      maxsize: 5242880, // 5MB
      maxFiles: 5,
      tailable: true,
    })
  )

  // Separate file for errors
  transports.push(
    new winston.transports.File({
      filename: path.join(logDir, 'terrain-editor-errors.log'),
      format: fileFormat,
      level: 'error',
      maxsize: 5242880, // 5MB
      maxFiles: 5,
      tailable: true,
    })
  )
} else {
  // If app not ready yet, add file transports when it becomes ready
  app.once('ready', () => {
    const logDir = app.getPath('logs')
    logger.add(
      new winston.transports.File({
        filename: path.join(logDir, 'terrain-editor.log'),
        format: fileFormat,
        maxsize: 5242880,
        maxFiles: 5,
        tailable: true,
      })
    )
    logger.add(
      new winston.transports.File({
        filename: path.join(logDir, 'terrain-editor-errors.log'),
        format: fileFormat,
        level: 'error',
        maxsize: 5242880,
        maxFiles: 5,
        tailable: true,
      })
    )
    logger.info('File logging initialized', { logDir })
  })
}

export const logger = winston.createLogger({
  level: logLevel,
  transports,
  exitOnError: false,
})

// Log startup info
logger.info('Logger initialized', {
  level: logLevel,
  isDevelopment,
  nodeEnv: process.env.NODE_ENV,
})
